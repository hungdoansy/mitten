# Multi-stage build for production. The build context is the repository root, not
# apps/bot: a pnpm workspace install needs the root lockfile and every package
# manifest, so `docker buildx build -f apps/bot/Dockerfile .` is the only shape
# that works. release.yml passes exactly that.
FROM node:24.22.2-alpine@sha256:8a32c8cf649a49915a66e81e7a609223c708d0adabf288ee3f4077d765542f85 AS builder

WORKDIR /repo

RUN npm install -g pnpm@11.1.3

# Manifests first, so a source-only change reuses the install layer. Every package
# manifest is needed: pnpm resolves the whole workspace graph before installing any
# of it, and a missing one silently drops that package's dependencies.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/bot/package.json ./apps/bot/
COPY packages/wire/package.json ./packages/wire/
COPY packages/db/package.json ./packages/db/

RUN pnpm install --frozen-lockfile

COPY packages ./packages
COPY apps/bot ./apps/bot

# Before anything typechecks: the bot resolves both shared packages through their
# compiled dist/ and their generated client, so these are prerequisites of the
# build rather than steps beside it.
RUN pnpm --filter @mitten/db run db:generate
RUN pnpm --filter "./packages/*" run build
RUN pnpm --filter @mitten/bot run build

# Produce a pruned, flat runtime tree. Requires injectWorkspacePackages in
# pnpm-workspace.yaml — without it @mitten/db deploys as a symlink
# that dangles the moment this directory is copied into another stage. --prod drops
# devDependencies, which is why prisma is a runtime dependency of the bot: the
# deployed image still has to run db:migrate.
RUN pnpm deploy --filter @mitten/bot --prod /prod/bot

FROM node:24.22.2-alpine@sha256:8a32c8cf649a49915a66e81e7a609223c708d0adabf288ee3f4077d765542f85 AS production

# Prisma downloads musl-linked engines on Alpine and still needs libssl present.
# Do not add glibc alongside it — mixing the two breaks the musl engine binaries.
RUN apk add --no-cache openssl

RUN npm install -g pnpm@11.1.3

RUN addgroup -g 1001 -S nodejs && \
    adduser -S nodejs -u 1001

# pnpm 11 verifies node_modules against the lockfile before running any script and
# will try `pnpm install --production` to reconcile it. In a deployed image that is
# wrong twice over: the tree is already final, and the init container would need
# registry access to run a migration. Left on, `pnpm run db:migrate` fails outright
# — the deployed tree is not writable by the runtime user — and the migration
# container fails on every start.
ENV pnpm_config_verify_deps_before_run=false

# WORKDIR creates /app as root, and COPY --chown only sets the ownership of what it
# copies, not of the directory it copies into. Anything that writes a temp file next
# to the app then fails with EACCES.
WORKDIR /app
RUN chown nodejs:nodejs /app

# The whole deployed tree, not just dist/. `pnpm deploy` places the bot's
# package.json as a sibling of dist/, and that adjacency — not WORKDIR — is what
# makes dist/utils/logger.js's require("../../package.json") resolve to the bot's
# own manifest and keep the log `version` tag correct. A relative require
# resolves against the calling module's directory, never against cwd.
#
# WORKDIR still matters for a different reason: compose's `migration` service runs
# `["pnpm", "run", "db:migrate"]` with no working_dir override, so the package.json
# carrying that script has to be here.
COPY --from=builder --chown=nodejs:nodejs /prod/bot ./

USER nodejs

EXPOSE 7060

# Run node as PID 1 so it receives SIGTERM directly and the graceful shutdown
# handler fires. A shell form, or `pnpm start`, reintroduces a parent that does not
# forward signals — which is how Bull jobs were abandoned on every redeploy before.
ENV NODE_ENV=production
# The release tag, set by release.yml, so the admin console can show which version runs.
ARG APP_VERSION=dev
ENV APP_VERSION=$APP_VERSION
CMD ["node", "dist/index.js"]

# Multi-stage build for the admin console. Build context is the repository root, not
# apps/console: a pnpm workspace install needs the root lockfile and every package
# manifest. Build with `docker buildx build -f apps/console/Dockerfile .`
#
# Give this image its own `buildcache` tag — sharing the bot's makes the two builds
# evict each other's layers.
FROM node:24.22.2-alpine@sha256:8a32c8cf649a49915a66e81e7a609223c708d0adabf288ee3f4077d765542f85 AS builder

WORKDIR /repo
RUN npm install -g pnpm@11.1.3

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/bot/package.json ./apps/bot/
COPY apps/console/package.json ./apps/console/
COPY packages/wire/package.json ./packages/wire/
COPY packages/db/package.json ./packages/db/
RUN pnpm install --frozen-lockfile

COPY packages ./packages
COPY apps/console ./apps/console

# The console's one workspace dependency, @mitten/wire, resolves through its compiled
# dist/, so it builds first. No Prisma: the console reaches data only through the bot.
RUN pnpm --filter @mitten/wire run build

# Build in the workspace, where tsconfig's `extends: "../../tsconfig.base.json"` still
# resolves. Building inside a deployed tree does not.
RUN pnpm --filter @mitten/console run build

# Prune afterwards. injectWorkspacePackages hard-copies @mitten/wire in rather than
# symlinking it, which is what makes the result self-contained; the
# already-built .next comes along with the package contents.
RUN pnpm deploy --filter @mitten/console --prod /prod/console

FROM node:24.22.2-alpine@sha256:8a32c8cf649a49915a66e81e7a609223c708d0adabf288ee3f4077d765542f85 AS production

RUN npm install -g pnpm@11.1.3

RUN addgroup -g 1001 -S nodejs && adduser -S nodejs -u 1001

# pnpm 11 verifies node_modules against the lockfile before running any script and
# would try `pnpm install` in a tree that is already final. See
# docs/solutions/runtime-errors/pnpm-verify-deps-before-run-breaks-deployed-image-scripts.md
ENV pnpm_config_verify_deps_before_run=false

WORKDIR /app
RUN chown nodejs:nodejs /app
COPY --from=builder --chown=nodejs:nodejs /prod/console ./

USER nodejs
EXPOSE 7061
ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
ENV PORT=7061

# Exec form and node directly: a shell or package-manager parent does not forward
# SIGTERM. See docs/solutions/runtime-errors/container-sh-c-entrypoint-eats-sigterm.md
CMD ["node", "node_modules/next/dist/bin/next", "start"]

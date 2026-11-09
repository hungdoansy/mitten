# mitten

mitten is a Slack bot that syncs GitHub pull requests and GitLab merge requests into Slack threads:
paste a PR link, and every push, review, comment, merge and close posts under it. The system as
built: [docs/architecture.md](docs/architecture.md) (diagrams for people: `docs/architecture.html`). Shared vocabulary: [docs/concepts.md](docs/concepts.md).

`AGENTS.md` is a symlink to this file, so agents that read that name get the same instructions.

## Workspace

A pnpm workspace on **pnpm 11.1.3 and Node 24.22.2**, pinned to the exact patch in `engines`,
`.node-version`, the CI `setup-node` step and the Dockerfile base image.

| Package | Owns |
| --- | --- |
| `apps/bot` (`@mitten/bot`) | The bot: Slack surface, webhooks, queues, provider adapters |
| `apps/console` (`@mitten/console`) | Next.js 16 admin UI. Slack sign-in plus an email allowlist; reads and acts only through the bot's `/admin` API |
| `apps/site` (`@mitten/site`) | The landing page and the setup guide (`/setup`): Next.js 16 exported to static HTML (`out/`), hosted on Vercel |
| `apps/mcp` (`@mitten/mcp`) | MCP server for AI assistants: reads and acts through the bot's `/admin` API as one console admin, like the console. [docs/mcp.md](docs/mcp.md) |
| `packages/wire` (`@mitten/wire`) | What goes over the wire between bot and console: the `/admin` request and response types, and the parsers both sides use. No Prisma |
| `packages/db` (`@mitten/db`) | Prisma schema, migrations and the generated client; the bot is its only consumer |

- **Build `packages/*` before typecheck or test.** The bot resolves `@mitten/db` and
  `@mitten/wire`, the console `@mitten/wire`, through their compiled `dist/`; skipping the build
  reads as `Cannot find module '@mitten/db'`. `pnpm build:packages` (or `pnpm verify`) does it. See
  [fresh worktree needs install and db:generate](docs/solutions/developer-experience/fresh-worktree-needs-install-and-db-generate-before-checks.md).
- **`apps/site` is static and standalone**: no server code, no workspace imports. The only shared files
  are the emoji in `assets/emoji/` and `docs/setup.md`, which the build publishes as `/setup.md`
  next to `/llms.txt`, the site's index for AI agents.
- **The bot is the only way into Postgres, Redis and Bull.** `apps/console` and `apps/mcp` never import
  `apps/bot`, `@mitten/db`, `ioredis` or `bull` (each has a `no-direct-data.test.ts`); they call
  `/admin` through their `bot-api.ts`, and an action there runs the same bot function a Slack command
  does. Shapes they share with the bot go in `@mitten/wire`.
- **Every console page, route handler and server action calls a guard** (`requireAdmin*` in
  `apps/console/src/lib/auth/guards.ts`); `src/lib/auth/__tests__/coverage.test.ts` fails CI otherwise.
- **`db:migrate` stays a script of `apps/bot`**: the image runs `pnpm run db:migrate` from its WORKDIR.
- Every install knob (`overrides`, `allowBuilds`, the version catalog) lives in `pnpm-workspace.yaml`.

## Commands

Run from the repo root. **pnpm only.**

| Command | Does |
| --- | --- |
| `pnpm dev` | Start Postgres and Redis (`docker-compose.dev.yml`), then the bot with `tsx watch` |
| `pnpm dev:console` | The console's Next dev server on :7061 (after `pnpm dev` has the databases up) |
| `pnpm diagnose` | Check a setup: `.env` values, the Slack token, the GitHub App and GitLab token, the bot locally and through `BASE_URL`, the webhook routes. Prints verdicts, never secrets; `--offline`, `--json`. Not `pnpm doctor`, a pnpm built-in |
| `pnpm dev:site` | The landing page's Next dev server on :7062; needs nothing else running |
| `pnpm verify` | What CI checks, minus the final build: Prisma client and `packages/*` built, then format, lint, typecheck (operator scripts too) and test. Run it before calling a change done |
| `pnpm build` / `pnpm test` / `pnpm typecheck` | Every package |
| `pnpm build:packages` | Generate the Prisma client and build `packages/*` |
| `pnpm check:fix` | oxlint --fix and oxfmt --write |
| `pnpm --filter @mitten/db db:generate` | Regenerate the Prisma client — after any schema change |
| `pnpm --filter @mitten/bot db:migrate` | Apply migrations |
| `pnpm --filter @mitten/bot db:migrate:dev` | Create and apply a dev migration |
| `pnpm --filter @mitten/bot db:reset` | Reset the local database |

Setting mitten up for someone on their own computer: the `setup-local` skill
(`.claude/skills/setup-local/`) runs [docs/setup.md](docs/setup.md) with them.

## Request flow

```
POST /webhooks/{provider} -> adapter.verifyWebhook -> enqueue the raw delivery (200)
  -> git worker: adapter.parseWebhook -> PrEvents -> trackings by PR identity
  -> neutral notices (joined, event, reaction) in each tracking's channel outbox
  -> outbox worker, one at a time per channel: render -> slackSender -> post in the thread
  -> delivered:{provider}:{deliveryId}:{channel}:{tracking}
```

Slack commands, shortcuts and the console's `/admin` call the same services; their thread posts
(tracking acks, untrack confirmations) go through the same outbox. Only messages to one person go
straight through `slackSender`: replies to whoever asked, and the access DMs (`services/approvals.ts`).

## Gotchas

- Never read, print or edit `.env` or a `*.pem` file: they hold live secrets, and `.claude/settings.json`
  denies it. `.env.example` lists every variable and what it is for; `pnpm diagnose` says which
  are set and whether they work, without printing them.
- Never read `process.env` outside `apps/bot/src/config/index.ts`; env carries secrets and runtime
  vars only — [config lives in code](docs/solutions/conventions/config-lives-in-code-env-carries-only-secrets.md).
- A new env var gets a line in the Zod schema: `apps/bot/src/config/env.ts` (checked at boot), or
  `ENV` in `apps/console/src/lib/config.ts` (checked when read, so `next build` needs no secrets).
- Read `config.*` inside methods, never into constructor fields.
- `setTimeout` does not survive a redeploy; later work goes through Bull.
- Send idempotency rests on the delivered marker, not the lock — [delivered marker](docs/solutions/conventions/gate-delivery-idempotency-on-delivered-marker-not-the-lock.md).
- `repoPath` is lowercase; compare PR identity (`refKey`), never URLs.
- Provider SDKs and adapter internals are imported only under `src/providers/` — [providers rule](.claude/rules/providers.md).
- `await import()` of a named export is `undefined` under `tsx` — [details](docs/solutions/developer-experience/await-import-named-export-undefined-under-tsx.md).
- oxfmt never rewrites Markdown; `.oxfmtrc.json` excludes it — [why](docs/solutions/conventions/exclude-markdown-from-oxfmt-enforce-format-in-ci.md).

## Logging

`logger` from `@/utils/logger`; JSON in production. `apps/bot/src/utils/__tests__/logging-convention.test.ts`
enforces the first, second and last:

- Pass the `Error` itself: `logger.error("message", { error })` — never `error.message`.
- Context is an object literal with flat keys (`channelId`, `prUrl`), never a positional argument.
- Never log a Slack payload or a message's text: ids, lengths and PR URLs only. A payload carries a
  `response_url` that can post to the channel, and message text is the workspace's private talk.
- Never use a key the pipeline owns (`timestamp`, `message`, `level`, `status`, `service`, `env`,
  `version`, `host`, `hostname`, `name`); namespace it (`httpStatus`, `prHost`) —
  [why](docs/solutions/conventions/winston-timestamp-meta-key-overwrites-the-log-time.md).

## Conventions by area

`.claude/rules/`: [providers](.claude/rules/providers.md), [Slack](.claude/rules/api-slack.md),
[queues](.claude/rules/queue-patterns.md), [services](.claude/rules/service-patterns.md),
[database](.claude/rules/database-prisma.md), [tests](.claude/rules/testing.md),
[file naming](.claude/rules/file-naming.md), [console and `/admin`](.claude/rules/console-and-admin-api.md),
[docs with two copies](.claude/rules/docs.md): the setup guide is `docs/setup.md` (for AI) and the
site's `/setup` page (for people, `apps/site/src/app/setup/page.tsx`); the architecture is
`docs/architecture.md` and `docs/architecture.html`. Each pair has the same content; change both
together. `docs/setup.html` only redirects to the site.
Internal imports use `@/`; type-only imports use `import type`. `docs/solutions/` holds write-ups of
past problems — search it before changing a documented area.

- **American spelling** in code, UI text and docs: `authorized`, `behavior`, `color`. One spelling,
  so a search finds every use.
- **Every app and package keeps its code under `src/`.** The console's shared components live in
  `apps/console/src/components/`; a component only one route uses stays next to that route.

## Git and CI

- **Never push and never create a branch without the owner's explicit OK at the time.** Committing
  on the current branch, `main` included, is fine.
- Default branch `main`. Commits are commitlint `type(scope): description`; types `feat` `fix`
  `docs` `style` `refactor` `perf` `test` `build` `ci` `chore` `revert`.
- `ci.yml` runs format, lint, typecheck, test and build on every pull request and every push to
  `main`; `release.yml` runs
  the same checks on a `v*.*.*` tag, then publishes the bot and console images to GHCR.
  Run `pnpm check:fix`, then `pnpm verify`.
- A user-facing feature adds its rows to [docs/regression-checklist.md](docs/regression-checklist.md)
  in the same change.

## Working with the owner

- When the owner sends several questions and asks for answers first, answer each with a
  recommendation and change nothing until they confirm.

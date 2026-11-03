---
paths:
  - "apps/console/**"
  - "apps/mcp/**"
  - "apps/bot/src/http/admin/**"
  - "apps/bot/src/services/admin/**"
  - "apps/bot/src/services/pause.ts"
  - "apps/bot/src/services/slack/pause-gate.ts"
  - "apps/bot/src/services/slack/untrack.ts"
  - "apps/bot/src/services/access-settings.ts"
  - "apps/bot/src/services/slack-users.ts"
  - "packages/wire/**"
---

# Console and the `/admin` API

How the console and the bot talk, and what each side owns. The owner settled each rule below;
reversing one is the owner's call. The operator's view is [docs/console.md](../../docs/console.md).

## The bot is the only gateway

- **Only the bot reaches Postgres, Redis, Bull and the Slack bot token.** The console reads and acts
  only through the bot's `/admin` API, served on the bot's own port, via
  `apps/console/src/lib/bot-api.ts`. No console file imports `apps/bot`, `@mitten/db`, `ioredis` or
  `bull`; `apps/console/src/lib/__tests__/no-direct-data.test.ts` fails CI otherwise. One gateway
  means one place runs the checks.
- **`apps/mcp` is a second `/admin` client, held to the same rules.** It mints the console's JWT
  (`apps/mcp/src/bot-api.ts`) for the admin its settings name, imports only `@mitten/wire` from the
  workspace (`apps/mcp/src/__tests__/no-direct-data.test.ts`), and offers its write tools only with
  `MITTEN_MCP_WRITES=on`. A new `/admin` route an assistant has a use for gets a tool in
  `apps/mcp/src/tools.ts`. The bot cannot tell its calls from the console's: both are "from the
  admin console". Operator's view: [docs/mcp.md](../../docs/mcp.md).
- **A console action runs the same bot function a Slack command does.** Untrack from the shortcut,
  `/mitten untrack` and the console's Stop all call `untrack()` in
  `apps/bot/src/services/slack/untrack.ts`, which stops the trackings at once and queues the same
  confirmation in each thread's outbox (the console's adds "from the admin console"). The console
  gets its answer before Slack does. A new action gets one function that every surface calls,
  never a copy per surface, and its channel posts go through the outbox.
- **The audit log records console actions only.** The bot writes each entry (`act()` in
  `apps/bot/src/http/admin/index.ts`), with the admin taken from the token. Slack commands are not
  audited.

## Auth

- **The console mints a JWT for every request**: HS256 signed with `CONSOLE_API_SECRET` (the same
  value on both apps, at least 32 characters), 60 seconds, `aud: "mitten-admin"`, `sub` = the Slack
  user id, plus `email`. The browser never calls the bot.
- **The bot checks the email against `CONSOLE_ADMIN_EMAILS` again**, not only at sign-in: 401 for a
  bad token, 403 for an email not on the list. With no secret set, every `/admin` path answers 404,
  so a bot deployed without a console exposes nothing.
- **Sign-in stays in the console** (Slack OAuth). Its `state` is an httpOnly, SameSite=Lax cookie
  scoped to the callback, never a Redis key: the console holds no Redis connection.

## Pause

- **Pause, not shutdown.** `/admin` and `/health` stay up so the console can resume. While paused:
  verified webhooks get 200 and are dropped (forged ones still get 401), `process_webhook` jobs
  and every outbox notice drop their work (untrack confirmations included), commands and shortcuts
  reply with `PAUSED_TEXT`, and pasted links are ignored. Nothing is replayed on Resume: a backlog
  would flood threads.
- **The flag is one Postgres row (`bot_pause`), cached 5 seconds per process. No Redis copy, no
  lock.** Two stores drift, and Redis can evict the key and silently resume. Pause (an upsert that
  keeps the first pauser) and resume (a delete) are idempotent and there is no toggle, so concurrent
  clicks cannot conflict.

## Access writes

- **Settings save as one versioned write.** The console sends every setting with the `version` it
  loaded; the bot refuses a stale version (`AccessSettingsService.save`) instead of overwriting, and
  writes one audit entry per changed setting. The console shows a review of every change, from
  `describeChanges` (`apps/console/src/app/(admin)/settings/describe-changes.ts`), before it saves.
- **A channel or person switch is stored where Slack's side reads it.** The console's routes call
  `setChannelOn` (`services/channels.ts`) and `setPersonMayTrack` (`services/access.ts`); Slack's
  side reads the same switches through `isChannelOn` and `personAccess`. The audit entry is written
  by `services/admin/access.ts`; a person's switch also lands on their activity.

## `@mitten/wire`

- **What both sides need goes in `packages/wire`**: the `/admin` request and response types, and
  the values both run (page sizes, audit labels, the JWT audience and lifetime, the search and filter
  parsers). No Prisma, no runtime dependencies. Every timestamp in it is epoch milliseconds.
- **It is a package because the console cannot import `apps/bot`**: that loads the bot's config,
  which reads `.env`, plus Prisma and Bolt.
- **The name is the owner's choice.** `admin-api`, `admin-contract`, `shared` and `protocol` were
  considered and turned down; do not rename it.

## Left out on purpose

- "Check PRs against hosts" (`POST /admin/trackings/check-stale`) runs inside the request, up to 60
  seconds, not as a queued job.
- `/admin` has no rate limiter: every request already needs a signed token.

Revisit either only if it causes a problem.

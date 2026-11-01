---
paths:
  - "apps/bot/src/services/**"
---

# Services

## Singletons

A service that holds a connection or state is a class with a private constructor, a static
`getInstance()`, and an exported camelCase instance (`export const cacheService =
CacheService.getInstance()`). Callers import the instance, never the class. A stateless service is
a module of plain exported functions (`services/trackings.ts`, `services/linking.ts`,
`services/admin/*`), and Postgres is the exported `prismaClient` (`database/prisma.ts`).

## Config is read lazily

Read `config.*` inside each method, never into a constructor field, so a value is never frozen at
construction. Never read `process.env` outside `apps/bot/src/config/index.ts`.

## Errors

Background work — Bull processors, webhook ingestion, the cleanup job — has nobody waiting on it.
A Bull processor logs a failure with context ids and rethrows it, so Bull's attempts and backoff
retry it (a failed post in `deliverNotice`); one a retry cannot fix is logged and dropped (a
payload that verifies but does not parse). A lookup that only enriches the work (mentions, the
rate limiter, Redis cache reads) catches, logs, and returns a safe default, so it never stops it.

Never swallow an error where someone is waiting on the outcome:

| Caller | Do instead |
| --- | --- |
| An interactive entry point (`app.command`, `app.action`, `app.view`) | Let it throw; the handler's own catch sends the ephemeral error. See [let interactive entry points throw](../../docs/solutions/conventions/let-interactive-entry-points-throw-swallow-only-in-background-services.md). |
| A best-effort side effect riding on a durable write (an unlink's token revocation, a link's DM) | Log it and let the write stand. See [roll back only on the record's own write failure](../../docs/solutions/conventions/rollback-only-on-the-records-own-write-failure-not-a-best-effort-side-effect.md). |

Log the caught value itself — `logger.error("Failed to post", { error, channelId })` — never
`error.message` and never positionally. `utils/__tests__/logging-convention.test.ts` enforces it. When the
message text is needed (to build a hint), derive it into a local and still log `{ error }`.

## Import cycles

The Slack service loads the handler modules, which reach back into services that import it. Where a
service needs `slackService` and sits on that cycle, require it lazily inside the function, with a
type-only import for the type:

```typescript
import type * as SlackModule from "@/services/slack"

const { slackService } = require("@/services/slack") as typeof SlackModule
```

Prefer a static import everywhere else. `await import()` of a named export yields `undefined`
under `tsx` — see [await import named export undefined under tsx](../../docs/solutions/developer-experience/await-import-named-export-undefined-under-tsx.md).

## Timers do not survive a redeploy

Anything that must happen later goes through Bull (a delayed job) or Redis state that boot re-reads,
never `setTimeout`.

## Health checks

Postgres and Redis each have a `boolean` probe (`prismaService.healthCheck()`,
`redisService.ping()`); `/health` and boot call them. A new external store gets one too.

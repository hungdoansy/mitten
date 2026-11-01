---
title: "Only winston writes to stdout; and gate verbosity on LOG_LEVEL, not on NODE_ENV"
date: 2026-08-08
category: conventions
module: logging
problem_type: convention
component: database
symptoms:
  - "Plain-text `prisma:query` lines with full SQL show up beside the JSON logs"
  - "Prisma errors never match a log query on the `service` tag"
  - "A deployment ships developer-formatted logs because it set NODE_ENV to unlock something else"
root_cause: configuration_error
resolution_type: refactor
severity: medium
related_components:
  - "apps/bot/src/database/prisma.ts"
  - "apps/bot/src/services/slack/index.ts"
  - "apps/bot/src/utils/logger.ts"
  - "apps/bot/src/config/index.ts"
tags: [logging, winston, prisma, bolt, stdout, node-env, app-env, log-level, observability]
---

## What went wrong

Prisma was configured with the short string form, `log: ["query", "error", "warn"]`, chosen by a
`NODE_ENV === "development"` check. A bare level string means Prisma prints the line itself, to
stdout. It never passes through `apps/bot/src/utils/logger.ts`, so it gets none of what that
logger adds: JSON shape, `status`, the `service`/`env`/`version`/`hostname` tags, the
`error.{kind,message,stack}` fold, or `LOG_LEVEL` filtering. The query lines also lacked a
duration, the one field that makes a query log worth having, and they cost ingest on every
webhook.

The lines appeared in a deployment whose image sets `NODE_ENV=production`, which meant the
deployment had overridden it to `development`. It had done so for an unrelated reason, and in the
same stroke switched the whole logger to the colored one-line dev format.

Two separate lessons came out of it.

## 1. A library logger is a second log pipeline; adapt it or turn it off

Nothing in the bot writes to stdout except winston. Any dependency with its own logging (an ORM,
an SDK, a queue client) is a writer that bypasses that, often on by default. Libraries usually
offer one of two hooks, and the bot uses both:

- **Logger injection**: `@slack/bolt` takes a logger object, and `services/slack/index.ts` passes
  one whose `debug`/`info`/`warn`/`error` call the matching `logger` method.
- **Events**: Prisma takes `{ level, emit: "event" }` definitions, and `database/prisma.ts`
  attaches `$on("error" | "warn" | "query", ...)` listeners that log through winston.

Wire the hook in the same change that adds the dependency. When one stray line turns up, sweep the
class, not the line: `prisma:error` and `prisma:warn` had the same bypass, and they were the costly
half, since an engine error was invisible to every query on the app's tags. Those were routed, not
silenced; only the low-value `query` level was gated.

A quick sweep of our own code (a library's writes will not show up here, so check new dependencies
separately):

```bash
grep -rnE "console\.(log|info|warn|error|debug)|process\.(stdout|stderr)" apps/bot/src
```

## 2. Key a decision on a variable that means that decision

`NODE_ENV` is set by whoever deploys the bot, and to them it reads as an environment label. Using
it as the verbosity switch meant a label change silently turned SQL logging on. `LOG_LEVEL=debug`
is a deliberate, obviously-named act, so `buildPrismaLogConfig(logLevel)` reads only that, and
`apps/bot/src/database/__tests__/prisma.test.ts` asserts the result does not move with `NODE_ENV`.

The bigger smell was that `NODE_ENV` answered three different questions at once: is this a built
image (log format), which tier is this (the `env` tag), and should some extra routes exist. A
deployment that wanted a different answer to one of them had to accept the wrong answer to the
others. The fix splits by question: `NODE_ENV` keeps build mode (the logger picks JSON when it is
`production`), and `APP_ENV` carries the tier, read by `resolveAppEnv` in `config/index.ts`.
`resolveAppEnv` never falls back to `NODE_ENV` (that would re-couple them) and treats unset or blank
as `development`, so the code could ship before any deployment config changed.

Two checks worth doing whenever a long-wrong env var is corrected:

- **Grep every consumer first.** Flipping `NODE_ENV` to `production` would also have switched on
  two never-rotated winston file transports for the first time. They were deleted; the logger now
  writes to the console transport only.
- **Ask whether a gate you are preserving ever evaluated the other way in the environment that
  runs.** The extra routes had been reachable all along behind a token; their env gate had never
  once been closed. Keeping it would only have broken them the day someone fixed the variable.
  (The routes have since been removed.)

## Details in `database/prisma.ts`

- `query` is left out of the definitions unless `LOG_LEVEL` is `debug`, rather than muted inside
  the listener, so the engine does not build an event per statement.
- `formatPrismaQueryLog` returns `{ query, durationMs, target }` and drops `params`, the bound
  values (emails, tokens, bodies). A test asserts their absence.
- A Prisma `LogEvent` is not an `Error`, so the listeners log it as `prismaMessage` and
  `prismaTarget`: `error` is reserved for real Errors and `message` belongs to winston.
- Listeners attach inside `createClient` while the client still has the type inferred from `log`;
  once widened to `PrismaClient`, `$on` no longer knows the event names.

## Related

- [Log the raw error under the error key](log-raw-error-under-the-error-key-guard-by-position-not-spelling.md):
  why a non-Error must not go under `error`.
- [A `timestamp` meta key overwrites the log time](winston-timestamp-meta-key-overwrites-the-log-time.md):
  the other names a context key must not take.
- [Config lives in code; env carries only secrets](config-lives-in-code-env-carries-only-secrets.md):
  which values may come from env at all.
- `CLAUDE.md` § Logging holds the rules.

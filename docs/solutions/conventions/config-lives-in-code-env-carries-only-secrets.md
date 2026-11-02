---
title: "Config lives in code; env carries only secrets and runtime vars"
category: docs/solutions/conventions
date: 2026-08-14
module: config
component: configuration
problem_type: convention
applies_when:
  - "Choosing between a new env var and a literal in code"
  - "The env list holds values that are the same in every deployment"
  - "Someone proposes an env-override tier or a way to change config at runtime"
root_cause: config_surface_sprawl
resolution_type: process_change
severity: medium
related_components: [configuration, deployment]
tags: [config, env-vars, tuning-knobs, conventions]
---

# Config lives in code; env carries only secrets and runtime vars

## The test

Ask one question of any setting: **would two deployments ever hold different values?**

- **Yes: it is env.** Credentials and keys, the database and Redis URLs, and the facts that
  describe one deployment: `PORT`, `NODE_ENV`, `APP_ENV`, `LOG_LEVEL`, `BASE_URL`, the console's
  `BOT_URL`, `SLACK_TEAM_ID`, `CONSOLE_ADMIN_EMAILS` and the bot's `CONSOLE_URL`. The provider groups (`GITHUB_*`,
  `GITLAB_*`) count too: a deployment talks to the hosts it holds credentials for.
- **No: it is a literal in code.** Queue concurrency and retries (`config.queue`), channel spacing
  and the longest wait (`config.rateLimit`), the shutdown drain timeout
  (`config.app.httpDrainTimeoutMs`) are plain numbers in `apps/bot/src/config/index.ts`. Names that
  form the bot's contract with Slack (the slash command, action and shortcut ids) are in
  `apps/bot/src/constants/index.ts`.

There is no override for the second group. Setting `QUEUE_CONCURRENCY` or a `RATE_LIMIT_*`
variable does nothing because nothing reads it. To change one, edit the literal and redeploy.

## Where env is read and checked

| App | Only reader of `process.env` | Checked |
| --- | --- | --- |
| bot | `apps/bot/src/config/index.ts`, through the Zod schema in `config/env.ts` and `resolveProviders` in `config/providers.ts` | At boot; one error lists every missing or malformed var |
| console | `apps/console/src/lib/config.ts`, the `ENV` schema | When each value is read, so `next build` runs without secrets |

A new env var gets a line in the matching schema. `.env.example` lists exactly what the schemas
read: a sample line for a variable nobody reads tells operators about a setting that does not
exist.

## Why there is no override tier

Two such layers existed in earlier versions and both were deleted. They are described here so
nobody builds them again without meaning to.

- **`process.env.X || default` for every knob.** No environment ever set an override, so every
  read fell through to the default. What remained was dead branches and string parsing kept alive
  only for that round trip.
- **Settings changed at runtime** from a Redis-backed registry that a slash command could edit. The
  running bot no longer matched its source, so reading the code stopped telling you what it did.

What admins decide about their own workspace is a third thing, neither env nor code: the pause
switch (`bot_pause`) and the access settings (`access_settings`, with the channel and person
switches beside it). These are data an admin changes from the console, one versioned Postgres row
each, every change audited; the code still says what each value does. Tuning knobs never go there.

If one deployment truly needs a different value, make that single value env, with a schema line.
Do not add a tier.

A literal is also simpler than the env read it replaces. `parseInt(process.env.X || "5", 10)` is a
string that needs parsing and a guard against `NaN`; `concurrency: 5` is a typed number with its
reason in a comment beside it.

## Gotchas

- **Read `config.*` inside methods, not into constructor fields.** Production never changes
  config, but tests set a value on the shared `config` object for one case (see
  [testing.md](../../../.claude/rules/testing.md)), and a copy taken at construction never sees
  it. The console's getters are lazy for the same reason, and for `next build`.
- **Removing a setting is not finished when the code stops reading it.** Docs, rule files and
  operator-facing strings keep teaching it:
  [removing a config layer: sweep every surface](removing-a-config-layer-sweep-every-surface.md).

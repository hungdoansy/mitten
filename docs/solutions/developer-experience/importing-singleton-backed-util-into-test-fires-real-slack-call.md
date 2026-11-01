---
title: Importing a singleton-backed util into a test fires a real Slack auth call and crashes Jest
date: 2026-07-24
problem_type: test_failure
track: bug
category: developer-experience
module: services/slack
component: test-harness
tags:
  - jest
  - test-isolation
  - singleton
  - slack
  - unhandled-rejection
symptoms:
  - "Error: An API error occurred: invalid_auth"
  - "ELIFECYCLE Test failed after all suites report passed"
  - "crash appears only once a module gains an import that reaches the Slack singleton"
root_cause: "module-eval of a singleton service fires a real network call under the dummy test token"
resolution_type: mock-the-heavy-singletons-in-the-test
---

## Problem

Adding an import to a service — one that, somewhere down its graph, reaches `@/services/slack` —
makes that service's test file crash with `invalid_auth` even though every test in it passes. The
crash is a detached unhandled promise rejection that surfaces *after* Jest prints the green summary,
so it reads as "tests pass but the runner dies" (`ELIFECYCLE`).

## Symptoms

- `Error: An API error occurred: invalid_auth` with a `@slack/web-api` stack and **no `src/` or
  `*.test.ts` frame** — a floating rejection, not a failing assertion.
- Test summary shows all suites passed; the process then exits non-zero.
- Reproduces from importing the module alone. A one-line probe test that only does
  `import "@/services/slack"` reports `Tests: 1 passed`, then prints the `invalid_auth` error and
  exits 1.

## What Didn't Work

- **Suspecting the new code ran.** The code path behind the new import usually is not called by any
  test at all; the failure happens at import, before any test body.
- **Suspecting cross-file mock leakage.** Jest isolates the module registry per test file, and the
  crash reproduces with a single file.
- **Suspecting Redis.** `redisService` constructs its ioredis client at import too, but with
  `lazyConnect: true` (`apps/bot/src/services/redis.ts`), so nothing connects until the first
  command — and the error is `invalid_auth` (Slack), not a Redis error.

## Solution

`apps/bot/src/services/slack/index.ts` ends with
`export const slackService = SlackService.getInstance()`, which runs at import. The constructor
builds the Bolt `App` with `config.slack.botToken`; Bolt verifies that token with a real Slack call,
which under `jest.setup.cjs`'s dummy `SLACK_BOT_TOKEN` (`xoxb-test`) rejects — and nothing awaits
it.

The fix is the established pattern in this repo: any test whose module graph transitively pulls a
heavy singleton must stub that singleton so module-eval does no I/O. Mock `@/services/slack` at the
top of the test file, before the import of the code under test, with only the members the code
uses. From `apps/bot/src/services/__tests__/mentions.test.ts`, whose subject reads Slack profiles
through `slackService.getClient()`:

```typescript
jest.mock("@/services/slack", () => ({ slackService: { getClient: () => ({ users: { info: mockUsersInfo } }) } }))
```

and from the handler tests (`handlers/__tests__/pr-tracking.test.ts`, `handlers/__tests__/mentions.test.ts`,
`handlers/__tests__/review-message.test.ts`), whose subjects call `getBotUserId()`:

```typescript
jest.mock("@/services/slack", () => ({ slackService: { getBotUserId: () => "U_BOT" } }))
```

This is the same guidance as `.claude/rules/testing.md`: mock the singleton instance, not the class,
and mock only boundaries.

## Why This Works

The `invalid_auth` call originates from constructing the `slackService` singleton at import, not
from any test body. Replacing the module with a plain object means `getInstance()` never runs, so no
`App` is built and no network call is scheduled. The rejection was always detached (no `await` owns
it), which is why it crashed the process instead of failing a specific test.

## Prevention

- When you add an import to a service or util, trace whether it transitively reaches a singleton
  that does I/O at construction — today that is `slackService`. If so, every test in that module's
  graph must mock it, even tests that only exercise pure helpers. `redisService` and `prismaClient`
  are safe to *import* but not to *call*, so their tests mock them for the calls.
- Suspect a **detached rejection** whenever the suite reports all-passed but the runner exits
  non-zero, or a crash stack has no `src/`/`*.test.ts` frame. Isolate by importing the suspect
  module in a one-line probe test.
- If a mixed module has pure helpers the test relies on, mock the singleton it imports rather than
  replacing the whole module — see
  [spread `jest.requireActual` when mocking a mixed module](../conventions/spread-requireactual-when-mocking-a-util-module-that-also-exports-pure-logic.md).
- The real cure is to stop doing I/O at construction, but mocking the singleton is the correct
  per-test fix and matches the rest of the suite.

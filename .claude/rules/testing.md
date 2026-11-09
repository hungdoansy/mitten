---
paths:
  - "**/__tests__/**"
  - "**/jest.*"
---

# Testing Conventions

## Setup

- Jest 29 with `ts-jest`, CommonJS only (no ESM). `pnpm test` runs every package.
- A test sits in a `__tests__/` folder next to its source: `utils/crypto.ts` →
  `utils/__tests__/crypto.test.ts`. Test-only data goes in the same folder
  (`providers/github/__tests__/fixtures/`). `apps/bot/src/__tests__/test-layout.test.ts` and the
  console's `src/lib/__tests__/test-layout.test.ts` fail on a test placed anywhere else.
- `jest.config.cjs` maps `@/` to `src/`; tests import through `@/` like the code does.
- `apps/bot/jest.setup.cjs` fills in dummy values for the env vars `@/config` validates on import,
  so anything that imports config can load. When config starts requiring a new var, add it there.
  A test that needs real behavior mocks the service, not the env.
- `jest.setup.cjs` also stands in for `bull` and `ioredis`, so no test opens a real connection. A
  real one never closes, and with no Redis, as in CI, ioredis retries forever: Jest never exits
  and the CI job runs to its 15-minute timeout. Loading Bull fails the test file; a Redis command
  rejects with "This test reached the real Redis". Mock the service in the test (`@/services/outbox`,
  `@/services/slack-users`); a test of the queue or Redis layer mocks `bull` or `ioredis` itself.
  Local runs spread tests over worker processes that are killed at the end, which hides a leak;
  `jest --runInBand` shows it.

## What to test

A test is worth keeping only if it **goes red when the behavior breaks**. Before writing one, name
the bug it would catch; no answer, no test. Any change to behavior ships tests, in this order:

1. **Pure logic**: parsers, formatters, mappers (`refLabel`, `truncateMarkdownContent`, `isBot`).
   No mocks, most signal per line; always cover it.
2. **Edges and branches**: empty input, a fallback branch, unclosed markdown, which pattern wins
   when several match, off-by-one limits.
3. **Error paths**: services that catch and return a safe default. Make the dependency fail, assert
   the default.
4. **Regressions**: a fixed bug gets the test that would have caught it, named after the bug.

Skip:

- tests that restate the code, such as asserting a mock received exactly what you passed in;
- snapshots of big Slack block payloads (assert the one field that matters: `fallback`, a
  mention, a color);
- glue with nothing to break (a getter, a one-line pass-through).

## How to write them

- **Assert behavior, not implementation**; a refactor that keeps behavior keeps the test green.
  Exercise the public interface, never private methods.
- **Mock at the boundary**: the Slack API, `fetch`, Redis, Prisma, `Date.now()`. Never the function
  under test or a pure helper.
- Mock the exported singleton, not its class:

  ```ts
  jest.mock("@/services/redis", () => ({ redisService: { get: jest.fn(), set: jest.fn() } }))
  ```

- A pure function inside a module with heavy imports: mock those imported singletons as empty
  objects so the module loads (`apps/bot/src/services/slack/handlers/__tests__/mentions.test.ts`).
- Mocking a module that exports I/O and pure helpers together: spread `jest.requireActual` and
  replace only the I/O. Re-implementing the pure helpers in the factory tests your stub, and the
  real logic can break with the suite green. See
  [spread requireActual](../../docs/solutions/conventions/spread-requireactual-when-mocking-a-util-module-that-also-exports-pure-logic.md).
- **`clearMocks: true` clears call history only.** It is the only reset `jest.config.cjs` turns on
  (no `resetMocks`, no `restoreMocks`), so a `mockResolvedValue`, `mockRejectedValue` or
  `mockReturnValue` set in one test stays for the rest of the file. Reset implementations in
  `beforeEach` (`mockFn.mockReset().mockResolvedValue(...)`, as in
  `apps/bot/src/services/queue/__tests__/processors.test.ts`). Restore a `jest.spyOn` in
  `afterEach`, not at the end of the test: a failed assertion skips the rest of the body and the
  spy leaks.
- **Force config per test.** `config` loads the local `.env` through dotenv, so values such as
  `LOG_LEVEL` reach Jest although `jest.setup.cjs` never sets them. A test of a config-gated branch
  sets the value on `config` itself and puts it back in `afterEach`
  (`apps/bot/src/services/__tests__/bot-status.test.ts`); relying on whatever is ambient passes on
  one machine and fails in CI.
- Name the expected behavior: `it("returns null when the PR is not tracked")`.
- Cover the bad inputs too: empty, boundary, malformed, missing.
- **Prove the test can fail.** Break the code, watch it go red, restore. A test that stays green
  through the break is useless; fix it or delete it.

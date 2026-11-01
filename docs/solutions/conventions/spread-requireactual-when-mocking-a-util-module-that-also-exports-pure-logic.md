---
title: "Spread `jest.requireActual` when mocking a util module that also exports pure logic the test asserts on"
module: testing
date: 2026-08-09
category: conventions
problem_type: convention
component: testing_framework
severity: medium
applies_when:
  - "a test file jest.mocks a whole module to stop an import-time singleton or a network call from doing I/O"
  - "that same module also exports pure helpers the code under test calls"
  - "adding tests to an existing test file that already carries a module-level jest.mock"
root_cause: test_isolation
resolution_type: test_fix
related_components:
  - providers/registry
  - services/linking
tags:
  - jest
  - test-isolation
  - mocking
  - requireActual
---

## Context

`.claude/rules/testing.md` says to mock the heavy singletons a module pulls in so the module loads
without touching Slack/Redis/Prisma, and
[importing a singleton-backed util fires a real Slack call](../developer-experience/importing-singleton-backed-util-into-test-fires-real-slack-call.md)
documents what happens when you don't. The usual shape of that fix is a factory
`jest.mock("@/some/module", () => ({ ... }))` that lists the exports the test needs.

That factory replaces the **whole** module. When the mocked module also exports pure logic — a
classifier, a matcher, a predicate — the hand-written stub silently becomes the implementation under
test. The case that produced this rule stubbed a bot-login predicate as `login.endsWith("[bot]")`
while the real one also checked a set of bare logins; a test asserting "bot commits are excluded"
was graded against the stub, so deleting half of the real predicate would not have turned it red.

Several mitten modules mix the two halves:

- `@/providers/registry` (`apps/bot/src/providers/registry.ts`) — `matchAll` is pure logic
  (cross-adapter ordering by position in the text, then `refKey` dedupe), but the exported functions
  are bound to a registry built from `config.providers` and the real adapters.
- `@/services/linking` (`apps/bot/src/services/linking.ts`) — Prisma and Redis I/O
  (`startLink`, `completeLink`, `unlink`) beside `linkableProviders`, which only filters the enabled
  adapters.
- `@/services/slack/link-nudge` — the pure `providersToNudge` beside the I/O `nudgeUnlinkedPoster`.

## Guidance

Mock the boundary members only, and let everything else in the module stay real by spreading
`jest.requireActual`:

```typescript
const mockGetPr = jest.fn()
jest.mock("@/providers/registry", () => ({
  ...jest.requireActual("@/providers/registry"),
  // the only member that reaches a git host
  adapterFor: () => ({ getPr: mockGetPr }),
}))
```

`requireActual` loads the real module, so anything it imports at module scope still runs — here
`@/config`, both adapters, and through the GitHub adapter `@/services/redis`. Mock those singletons
separately rather than reaching back for the blanket module stub. The two mocks have different jobs:
the singleton mock keeps import-time I/O from happening, the partial module mock keeps network
functions from being called; neither needs to replace pure logic.

When a module offers a pure seam, prefer it. `registry.ts` exports `createRegistry(load)` — "Pure
over the adapter list, so tests can drive it with fakes" — and `apps/bot/src/providers/__tests__/registry.test.ts`
builds a real registry over two fake adapters to assert the ordering and dedupe directly.

## Where this shows up today

`apps/bot/src/services/slack/handlers/__tests__/review-message.test.ts` replaces `@/providers/registry` with a
factory. It gets half of this right: instead of writing its own URL regex, it pulls the real matcher
with `jest.requireActual("@/providers/github/urls")`. But `matchAll` itself is re-implemented as a
single-adapter call, so the real ordering and `refKey` dedupe never run in that file. Its "tracks two
spellings of one PR as one row" test still means something — `handleReviewMessage` collapses
repeats itself — but a regression in `matchAll`'s dedupe is caught only by `registry.test.ts`, not
here. Read the factory before trusting an assertion that depends on it.

## Why This Matters

A stub that approximates the real function does not fail — it agrees with whatever the test
expected, because you wrote both. That is the failure mode this repo's testing rules already warn
about ("prove the test can fail"): the mutation check passes locally against the stub and
tells you nothing about production behavior. The blast radius grows over time, because the next
person adding tests to that file inherits the stub without ever seeing the line that created it.

The size of the mock factory is a decent smell test. Stubbing one or two network functions is a
boundary mock. Stubbing five exports, three of which are pure, means the file is re-implementing the
module.

## When to Apply

- Adding tests to an existing test file that already carries a module-level `jest.mock` — read that
  factory before trusting any assertion that depends on it.
- Mocking a mixed module, like the three above, where the I/O and the pure helpers ship together.
- Not needed when the module is pure I/O (`@/services/redis`, `@/services/slack`,
  `@/database/prisma`) — there is no logic in it worth keeping real, and `requireActual` there would
  re-introduce the import-time client the mock exists to prevent.
- Not needed when the code under test never calls the pure half: `commands.test.ts` replaces
  `@/services/linking` outright, and that is fine as long as no assertion depends on
  `linkableProviders`' real filtering.

## Examples

Wrong — the stub is the implementation under test:

```typescript
jest.mock("@/providers/registry", () => ({
  matchAll: (text: string) => myOwnRegex(text),       // real ordering and dedupe gone
  enabledAdapters: () => [{ host: "github.com" }],
  adapterFor: () => ({ getPr: mockGetPr }),
}))
```

Right — only the member that does I/O is replaced, or the pure seam is used directly:

```typescript
jest.mock("@/providers/registry", () => ({
  ...jest.requireActual("@/providers/registry"),
  adapterFor: () => ({ getPr: mockGetPr }),
}))

// or, for the matching logic itself
const registry = createRegistry(() => [fakeGithub, fakeGitlab])
expect(registry.matchAll(text)).toEqual([...])
```

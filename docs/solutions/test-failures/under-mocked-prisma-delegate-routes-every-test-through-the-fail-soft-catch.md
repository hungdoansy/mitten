---
title: A prisma delegate missing from the test mock routes every test through the service's fail-soft catch
date: 2026-08-14
category: test-failures
module: services
problem_type: test_failure
component: service_object
severity: high
related_components:
  - prisma
  - background_job
applies_when:
  - Adding a read of a new Prisma model inside a service method that already has a try/catch returning a safe default
  - A `jest.mock("@/database/prisma")` factory enumerates delegates by hand
  - A new code path is added behind a degrade-to-default catch and the existing suite stays green
tags:
  - jest
  - prisma
  - mocking
  - fail-soft
  - silent-pass
---

## Symptom

A service method gains a read of a Prisma model and **degrades to a default** if the read throws.
Every existing test keeps passing — but none of them exercises the new path. The model's delegate is
`undefined` in the test's mock, `.findMany` throws `TypeError`, the catch swallows it, and every test
silently runs the fallback branch.

Nothing goes red. `pnpm test` is green, coverage looks fine, and the suite has quietly stopped
asserting the behavior the change exists to add.

## Root cause

Two ordinary decisions combine into a blind spot:

1. `jest.mock("@/database/prisma")` factories in this repo enumerate delegates by hand —
   `apps/bot/src/services/__tests__/mentions.test.ts` mocks
   `{ prismaClient: { accountLink: { findUnique, findMany } } }`, and several handler tests mock
   `{ prismaClient: {} }` outright. A model the test file never knew about is simply absent. There is
   no error for "you didn't mock this": accessing a missing property yields `undefined`, and the
   failure only surfaces one call later.
2. `.claude/rules/service-patterns.md` says a lookup that only enriches background work catches,
   logs, and **returns a safe default rather than re-throwing**. That is correct for production, and
   it is exactly what converts (1) from a loud crash into a silent branch swap.

So the more faithfully a service follows the repo's own error-handling convention, the more completely
an under-mocked delegate hides itself.

## Where it can hide today

`resolveActor` (`apps/bot/src/services/mentions.ts`) reads `accountLink.findUnique` inside a
catch that falls back to the plain `@username`. In `mentions.test.ts`, three of its six tests expect
that plain username — "writes an unlinked actor as a plain, escaped username", "falls back to the
plain username when the lookup fails", "skips the lookup for an actor with no host user id". All
three would stay green with `findUnique` missing from the mock. Only the three linked-actor tests —
which expect `<@U1>` — prove the read actually runs.

`handleReviewMessage` (`apps/bot/src/services/slack/handlers/pr-tracking.ts`) has the same shape one
level up: each `pRTracking.upsert` sits in its own try/catch that logs `Error creating PR tracking`
and moves on. A test that only asserted the "Now tracking" reply would pass with the delegate missing
and nothing tracked; `review-message.test.ts` asserts on `upsert` itself, which is what keeps it
honest.

## Resolution

When a method gains a read, widen every mock that reaches it and give the new delegate an explicit
neutral default, so the pre-existing tests keep asserting what they always did:

```ts
const mockPrisma = {
  pRTracking: { findMany: jest.fn(), upsert: jest.fn() },
  accountLink: { findUnique: jest.fn() },   // ← the new read
}
jest.mock("@/database/prisma", () => ({ prismaClient: mockPrisma }))

beforeEach(() => {
  // reset implementations explicitly: clearMocks does not (see .claude/rules/testing.md)
  mockPrisma.accountLink.findUnique.mockReset().mockResolvedValue(null) // "not linked", the old behavior
})
```

Then add at least one test whose expected output is reachable **only** through the new read — a
non-default value the fallback cannot produce.

## The gotcha worth remembering

**When you add a read behind a fail-soft catch, prove the new path runs before trusting a green
suite.** Mutation-checking is the cheap test: delete the *fallback* return (or make the catch
re-throw) and re-run. If the suite stays green, no test is reaching the new code — the tests are all
in the catch.

Do not "fix" this by making the service propagate. Whether a read degrades or propagates is a product
decision — a mention degrades to a plain name because a lookup error must not stop the message — and
it stays the same after the test is fixed. The catch is easy to fall into precisely because it is
correct.

Related: [spread `requireActual` when mocking a util module that also exports pure logic](../conventions/spread-requireactual-when-mocking-a-util-module-that-also-exports-pure-logic.md) — the same class of bug, where the mock grades your assertions against your own stub.

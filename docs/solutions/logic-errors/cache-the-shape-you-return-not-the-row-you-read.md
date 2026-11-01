---
title: "Cache the shape you return, not the row you read"
date: 2026-08-14
category: docs/solutions/logic-errors
module: cache
problem_type: logic_error
component: cache_service
severity: medium
applies_when:
  - "Adding or reviewing a cache-aside read that normalizes, maps or renames fields before returning"
  - "A value behaves differently on the second call than the first within a TTL"
  - "Deciding what a `jest.mock` of Redis should assert about a write-back"
root_cause: write_back_bypasses_the_normalization_step
resolution_type: bug_fix
tags:
  - cache
  - redis
  - prisma
  - null-vs-undefined
  - cache-aside
  - slack
related_components:
  - cache
  - queue
  - slack
---

# Cache the shape you return, not the row you read

## Symptom

None, for a long time. `getTrackedPRs` returned a correct-looking array every time and
no test failed. The divergence only exists between the *first* call for a PR and the
*second* one inside the 5-minute TTL, and nothing compared the two.

## Root cause

The method did its normalization on the way out but wrote the un-normalized rows in:

```ts
await redisService.setJSON(cacheKey, trackedPRs, this.CACHE_TTL)   // raw prisma rows
return trackedPRs.map((pr) => ({ ...pr, threadTs: pr.threadTs || undefined, /* … */ }))
```

A cache hit returns the stored value verbatim, so the two paths disagreed:

| | `channelName` / `messageTs` / `threadTs` |
| --- | --- |
| cache miss (database) | `undefined` |
| cache hit (Redis) | `null` |

Prisma yields `null` for a nullable column, `JSON.stringify` preserves `null`, and the
hit path never runs the `|| undefined` map. Callers cannot tell which path served them,
so this is a value that changes shape based on cache state — the hardest kind to
reproduce, because the first call after any invalidation looks right.

`threadTs` is the one that bit. It went straight into Slack's `thread_ts`, where an explicit
`null` is serialized into the API call while an absent key is simply omitted. And the second read
is not the rare case: a PR receiving several webhooks in a row is the *normal* case, so the wrong
shape was what Slack usually saw. (`processDelivery` and the outbox worker now copy `threadTs`
onto a job only when it is set, but nothing guards the other fields that way.)

## Resolution

Build the normalized array once (`toTrackedPR`), cache that, return it —
[cache.ts](../../../apps/bot/src/services/cache.ts).
Undefined keys drop out of `JSON.stringify` entirely, so a cache hit reads them back as
`undefined` and the paths agree.

## The gotcha worth remembering

**A cache-aside read has two return statements, and only one of them is usually reviewed.**
Any transformation applied between the database read and the `return` must happen *before*
the write-back, or the cache stores a different type than the function's signature claims.
The rule generalizes past nulls: field renames, date coercion, computed fields, and
defaulting all have the same failure.

Two practical consequences:

- **JSON round-tripping is part of the contract.** `createdAt`/`updatedAt` are typed
  `Date` on `TrackedPR` but come back as ISO **strings** on a cache hit, which no
  normalization can fix. Nothing reads them today; a caller that starts doing date math
  on a cached row will find this. Do not type a cached shape with `Date` and assume it.
- **Test the agreement, not each path.** Per-path tests both pass — that is precisely why
  this survived. The assertion that finds it replays what was cached through a real JSON
  round trip and compares against the database result:

  ```ts
  const [first] = await cacheService.getTrackedPRs(ref)
  // Redis gives back JSON, so replay the cached value through a JSON round trip.
  redis.getJSON.mockResolvedValue(JSON.parse(JSON.stringify(redis.setJSON.mock.calls[0]![1])))
  const [second] = await cacheService.getTrackedPRs(ref)
  expect(second!.threadTs).toBe(first!.threadTs)
  ```

  Asserting `setJSON` was called with `expect.any(Array)` — the obvious write-back
  assertion — passes against the bug. The round trip is what makes the test real.

## Related

- [Normalize tracked-PR rows before caching](../../../apps/bot/src/services/__tests__/cache.test.ts) — the suite this came from.
- `.claude/rules/testing.md` — mock boundaries, not logic; verify a test fails when the logic breaks.

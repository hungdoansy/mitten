---
title: "Batch identifier lookups must deduplicate input before concurrent fan-out"
module: "services/queue"
date: "2026-07-28"
problem_type: convention
component: utility
severity: medium
applies_when: "Code resolves a list of identifiers (user ids, emails, keys) by issuing one cache-then-fetch or database call per item, possibly concurrently with Promise.all, and the input can contain duplicates — several events by the same actor, several items sharing an owner"
tags:
  - "cache"
  - "rate-limit"
  - "batch-lookup"
  - "concurrency"
  - "mentions"
related_components:
  - "apps/bot/src/services/queue/processors.ts"
  - "apps/bot/src/services/mentions.ts"
---

# Batch identifier lookups must deduplicate input before concurrent fan-out

## Context

`processDelivery` (`apps/bot/src/services/queue/processors.ts`) turns one parsed webhook delivery
into notices for each tracking's outbox. Each event names an actor, and each actor is written in
Slack through `resolveActor(provider, host, providerUserId, username)`
(`apps/bot/src/services/mentions.ts`), which reads the `accountLink` table to decide between `<@U…>`
and a plain `@username`, and for a linked actor also calls Slack's `users.info` for the name and
avatar to post under.

The identifiers come from live data where **the same actor legitimately appears many times**: a
delivery's events usually share their actor (one review with several comments), and one PR is
often tracked in several channels.

## Guidance

Deduplicate the identifiers **before** issuing the per-item lookups, in the one place that owns the
fan-out — not at each call site. `processDelivery` does it with a per-delivery memo keyed by
identity, and it stores the **promise**, not the resolved value:

```typescript
// Resolved once per job: a delivery's events share their actor more often than not.
const actorCache = new Map<string, ReturnType<typeof resolveActor>>()
const actorFor = (event: PrEvent) => {
  const key = `${event.actor.providerUserId}|${event.actor.username}`
  if (!actorCache.has(key)) {
    actorCache.set(key, resolveActor(provider, event.ref.host, event.actor.providerUserId, event.actor.username))
  }
  return actorCache.get(key)!
}
```

Two properties make this the right shape:

- **Memoizing the in-flight promise closes the concurrent window.** Caching the *result* only
  helps callers that arrive after the first lookup finishes. Under `Promise.all`, every duplicate
  starts before any finishes, so all of them miss. Storing the promise on first sight means a
  duplicate arriving mid-flight awaits the same lookup.
- **The lookup sits above the per-target loop.** `actorFor` is awaited once per event, outside
  the loop over the PR's trackings, so a PR tracked in three channels costs one lookup, not three
  — see [hoist event-scoped work out of the per-target fan-out loop](hoist-event-scoped-work-out-of-per-target-fanout-loop.md).

The same holds for a batch helper over a plain list: `[...new Set(ids)]` before the
`Promise.all`, and key the returned `Map` by identifier so callers doing `.get(id)` with duplicated
input still resolve.

## Why This Matters

With a **cold cache**, the fan-out is the failure. N duplicates read the cache, all miss before
any writes back, and the result is a burst of **identical** upstream calls for one identifier.
Against a rate-limited API (Slack's members endpoints are a common one), the throttled calls come
back unresolved, so the affected user is silently dropped from that run's mentions — a correctness
bug that only shows up under a cold cache and duplicate input, exactly the conditions after a
deploy. Against a database it is merely wasted round trips, but the fix is the same.

A global concurrency cap would also bound the burst, but it is a broader change; deduplicating
bounds the fan-out to the number of *unique* identifiers, which is the actual fix.

## When to Apply

Any loop or batch that maps identifiers to a per-item async lookup and whose input can contain
duplicates. A cached, idempotent resolver makes a duplicated input *correct*, but not *cheap* —
dedup before the fan-out.

## Verification

`apps/bot/src/services/queue/__tests__/processors.test.ts` asserts the lookup count, not just the output:
"resolves the actor's mention once for a PR tracked in three channels" expects
`resolveActor` to be called once while three `event` notices are queued. Remove the memo and it goes
red.

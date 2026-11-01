---
title: "Make the delivered marker the idempotency gate for a channel post; the lock only breaks ties"
date: 2026-07-25
category: conventions
module: outbox
problem_type: convention
component: service_object
symptoms:
  - "A retried job posts the same Slack message twice"
  - "A notice never posts after its worker crashed mid-send"
root_cause: lock_ttl_asked_to_serve_two_opposite_goals
resolution_type: code_fix
severity: high
related_components:
  - "apps/bot/src/services/outbox/worker.ts"
  - "apps/bot/src/services/outbox/keys.ts"
  - "apps/bot/src/services/cache.ts"
  - "apps/bot/src/services/redis.ts"
  - "apps/bot/src/services/queue/index.ts"
tags: [idempotency, redis, delivery-lock, delivered-marker, bull-queue, outbox, slack, ownership-token]
---

## Why a dedupe is needed at all

Every channel post goes through one place: `postNotice` in `apps/bot/src/services/outbox/worker.ts`,
the per-channel outbox worker. The git worker, `untrack()` and the tracking handler queue notices;
the outbox renders and sends them.

Bull alone cannot promise a notice posts once. `enqueueNotice` uses the notice key as the Bull job
id, so queuing the same notice twice while the first job is still around is one job. But channel
outboxes keep only the last 50 completed jobs (`removeOnComplete: 50` in `services/queue/index.ts`).
When the webhook job is retried after some of its notices already went out, those jobs may be gone,
the same ids are accepted again, and without another check Slack gets the post a second time.

## Why a lock cannot be the answer

A Redis `SET NX` lock with a TTL looks like the fix, until you notice what the TTL has to do:

- Expire fast, so a worker that died holding it does not block every retry until Bull gives up and
  the notice is lost.
- Outlive the slowest Slack post, so a second worker cannot take an expired lock while the first is
  still sending and post again.

One number cannot satisfy both while the lock is what decides "already sent". Trying "throw when
held, let Bull retry" just moves the failure between a drop (long TTL) and a duplicate (short TTL).

## The protocol

**The authority is a marker that outlives retries.** `cacheService.markDelivered(key)` writes
`delivered:{key}` for a day, and only after `slackSender.post` returns. `isDelivered(key)` is the
first thing `postNotice` checks. The key is fixed when the notice is queued and travels on the job
(`services/outbox/keys.ts`): `eventKey` is `{provider}:{deliveryId}:{channelId}:{trackingId}`, with
`:joined` and `:reaction` suffixes for the notices queued beside it, and `trackedKey` /
`untrackedKey` for acks. A retry therefore always asks about its own key.

**The lock is a tiebreaker for two workers on the same key.** Bull's concurrency of 1 is per
process; with more than one replica, two workers can run the same job after a stall. So:

1. `isDelivered(key)`: true means return.
2. `acquireDeliveryLock(key)` (`delivery_lock:{key}`, 30 s). Held by someone else: log and return
   without throwing. If that holder is alive, it posts and marks. If it died, it never marked, and
   Bull's stalled-job recovery re-runs the job after the lease lapses.
3. `isDelivered(key)` again: another run may have posted and released between steps 1 and 2.
4. Render, wait for the channel's rate-limit slot, post, mark delivered.
5. `releaseDeliveryLock(key, token)` in `finally`.

Because a held lock means "skip", not "fail", recovery never spends the retry budget, and the TTL is
free to be chosen on operational grounds: longer than a slow post, about as long as Bull's stalled
check (the comment on `TTL.deliveryLock` in `services/cache.ts` says this).

**The lease is owned.** `acquireDeliveryLock` stores a fresh `randomUUID()` and returns it;
release goes through `redisService.delIfEqual`, a Lua compare-and-delete. A worker that stalled
past its lease cannot delete the lock a newer worker now holds.

**Strict reads, so "taken" and "Redis is down" stay apart.** The lock uses `setnxStrict` and the
marker read uses `getStrict`; both throw on an outage instead of answering `false`/`null`. A
swallowing primitive would make an outage look like "someone else holds it" and silently drop the
post. Each caller then picks its own direction on error.

## Fail toward a duplicate

A missing post is silent and unrecoverable: nobody sees the review or merge they were waiting for.
A duplicate is visible and harmless. So under Redis trouble every helper fails open:
`isDelivered` answers false, `acquireDeliveryLock` hands out a token anyway, and the send goes
ahead.

One related case marks delivered without a normal post: Slack answers a reply to a deleted thread by
posting at the top of the channel. `missedThread` deletes that post, stops the thread's trackings,
and the key is still marked, because a retry would only land in the channel again.

## Applying it elsewhere

Any retried job with an external side effect that cannot be rolled back (a post, an email, an
outbound webhook) and a queue whose completed-job dedupe can be evicted: gate on a persistent
per-effect marker set after the effect lands, keep any lock token-owned and skip when it is held,
and decide which failure is cheaper before choosing fail-open or fail-closed. The rules version of
this protocol is `.claude/rules/queue-patterns.md`.

Tests: `apps/bot/src/services/outbox/__tests__/worker.test.ts` and `keys.test.ts`.

## Related

- [Hoist event-scoped work out of the per-target fan-out loop](hoist-event-scoped-work-out-of-per-target-fanout-loop.md):
  the git worker loop that assigns these keys.
- [GitHub review verdicts dropped from the Slack thread](../integration-issues/github-review-verdicts-dropped-from-slack-thread.md):
  a missing post whose cause was not this dedupe.

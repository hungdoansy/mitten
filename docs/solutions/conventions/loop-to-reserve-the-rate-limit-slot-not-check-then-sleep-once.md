---
title: "A wait-returning rate limiter must loop to reserve the slot, not check-then-sleep once"
module: "services/outbox"
date: "2026-07-26"
problem_type: convention
component: background_job
severity: high
applies_when: "Gating a Slack post or reaction on rateLimiterService.checkChannelRateLimit and waitForRateLimit, above all in a worker draining a channel's backlog"
tags:
  - "rate-limit"
  - "redis"
  - "bull-queue"
  - "concurrency"
  - "throttle"
  - "slack"
related_components:
  - "services/rate-limiter"
  - "services/queue"
  - "slack"
---

# A wait-returning rate limiter must loop to reserve the slot, not check-then-sleep once

## Two calls that look like one

`apps/bot/src/services/rate-limiter.ts` splits the channel limit into two calls that do different
kinds of work:

- `checkChannelRateLimit(channelId)` **takes** the slot. It runs
  `SET rate_limit:channel:{id} 1 PX <channelDelay> NX` and returns `true` only to the caller whose
  SET won.
- `waitForRateLimit(channelId)` **measures** the slot. It reads the key's `PTTL` and returns
  milliseconds, capped at `maxWait`. It never sleeps.

The natural shape, "check; if refused, wait; then send", is broken twice over:

1. `await waitForRateLimit(...)` waits for a Redis read, not for time to pass. Drop the number it
   returns and nothing is throttled at all.
2. Even with a real sleep, waking up is not owning the slot. The key expired while you slept and
   nobody holds it. Send now, and the next job in the backlog, which woke at the same expiry, takes
   the free slot and sends in the same instant. The burst you meant to space out goes out together.

Both bugs once shipped together. The code looked like it throttled (it even called the wait),
so nobody noticed until Slack answered `rate_limited` under load.

## The rule

Send only after **your own** `checkChannelRateLimit` returned `true`. If it is refused, sleep the
measured time and go back to the acquire. Never fall through to the send.

## In mitten

`respectChannelRateLimit` in `apps/bot/src/services/outbox/worker.ts` is the only caller, and the
outbox worker runs it before every notice it sends: thread posts and root-message badges alike.

```ts
for (;;) {
  if (await rateLimiterService.checkChannelRateLimit(channelId)) return
  const waitMs = Math.max(await rateLimiterService.waitForRateLimit(channelId), MIN_RATE_LIMIT_RETRY_MS)
  await sleep(waitMs)
}
```

Why the loop needs each piece:

- **The 50 ms floor.** A refused slot can still measure 0: another worker took it and its key has
  not been read yet, or the `PTTL` read failed. Without a floor the loop would retry at once and
  pound Redis until the slot freed.
- **Milliseconds, not seconds.** An earlier version used `EX` and `TTL`. `TTL` rounds to whole
  seconds and reports 0 for the last part of a live key, so the loop spun with no sleep, logging
  on every pass, until the key expired. The slot now uses `PX` and `PTTL`.
- **Fails open.** If the SET throws, `checkChannelRateLimit` returns `true`, so a Redis outage
  delays nothing; it only loses the spacing.

The per-channel Bull queue processes one job at a time, and `backlogDelay` in
`apps/bot/src/services/queue/index.ts` spreads new jobs out when they are queued. Neither is the
guarantee: several bot replicas can each run a worker for the same channel, and enqueue spacing is
only a hint. The `NX` acquire in this loop is what actually spaces the posts.

## Tests

`apps/bot/src/services/outbox/__tests__/worker.test.ts`, in the block named "the channel's rate
limit is slept, not just measured": a free slot posts at once; a busy one sleeps and re-acquires
before posting; a refused slot that measures 0 still sleeps; and a badge waits for the slot too.

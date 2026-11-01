---
title: "Compute per-event values once, above the per-tracking loop, and know what the move changes"
date: 2026-08-07
category: conventions
module: queue
problem_type: convention
component: background_job
symptoms:
  - "One webhook for a PR tracked in N threads repeats the same mention lookups N times"
  - "A refactor described as behavior-preserving changes which inputs reach a guard"
root_cause: loop_invariant_work_inside_the_fanout
resolution_type: code_fix
severity: medium
related_components:
  - "apps/bot/src/services/queue/processors.ts"
  - "apps/bot/src/services/mentions.ts"
  - "apps/bot/src/services/queue/index.ts"
  - "bull"
tags: [fan-out, loop-invariant, bull-queue, outbox, mentions, performance, guard-widening]
---

## The problem

`processDelivery` (`apps/bot/src/services/queue/processors.ts`) takes one parsed delivery and
queues notices for every Slack thread that tracks the PR. For each event it loops over
`cacheService.getTrackedPRs(event.ref)`, one pass per tracking.

Much of what a notice needs does not depend on the tracking at all: who the actor is in Slack
(`resolveActor`), the linked author to cc (`resolveLinkedSlackMention`), the people the body
@-mentions (`resolveMentionedUsers`), the `NoticeMentions` built from them, and the close/reopen
delay. Each lookup is a Postgres query on `accountLink`, and a linked actor adds a Slack
`users.info` call for the name and avatar. Put inside the loop, a PR tracked in five channels pays
for five identical rounds of them, and nothing fails to tell you so.

## The rule

Sort the loop body into two piles before touching it:

- **Event-scoped**: derived only from the event and the provider. Compute it once, above the loop.
- **Tracking-scoped**: needs `trackedPR` (its channel, thread, root message, id). Only this stays
  inside.

Today's code says it in a comment, `// These depend only on the event, not on the tracking, so
compute them once.`, and keeps only these per tracking: the notice key (`eventKey`, which embeds
the channel and tracking id), `countTrackedInThread`, the join check (`joinsThread`, keyed on the
thread), the enqueue calls, and the root badge, which needs `trackedPR.messageTs`. Actors are also
memoized across the events of one delivery (`actorCache`), since a push or a review often carries
several events by the same person.

## What a hoist changes besides speed

A passing test suite will not show any of these, so check them in review.

**1. A shared object now rides on every job.** The same `event` and `mentions` objects go into
every tracking's `OutboxJob`. That is safe because Bull 4 keeps `job.data` by reference and only
runs `JSON.stringify` while writing the job (`Job.prototype.toData` in `bull/lib/job.js`), and
`processDelivery` awaits each `enqueueNotice` before building the next. Fire the enqueues without
awaiting, or mutate the shared object after queuing it, and one tracking's change can leak into a
job already handed to Bull. Re-check this before moving to another queue library.

**2. Moving a guard earlier widens what reaches the code behind it.** The cheap check here is
`getTrackedPRs` returning nothing, and the mention lookups sit after it, so they only ever see PRs
someone tracks (`does not resolve mentions for a PR nobody tracks` pins that). Everything in front
of it, `adapter.parseWebhook` included, sees every delivery from every repo the app is installed
on. If you pull work in front of a guard to save the guard's cost, re-read that work for inputs
it never had to handle before: a field that was always a string for tracked PRs may be missing or
another type elsewhere. Guard the type (`typeof body === "string"`), not just presence.

**3. Failure becomes per event instead of per target.** One failed lookup now affects every
thread's notice the same way. That is acceptable here because the mention helpers in
`services/mentions.ts` catch, log and fall back (an unlinked actor posts as `@username`), so the
worst case is a missing Slack mention in every thread, not a lost post. Say so in the PR instead
of claiming "no behavior change".

**4. Bugs look different.** A shared-value mistake shows up as every thread wrong in the same way,
which a test asserting on one tracking will miss. Assert across several.

## Tests that pin it

`apps/bot/src/services/queue/__tests__/processors.test.ts`:

- `resolves the actor's mention once for a PR tracked in three channels`
- `does not resolve mentions for a PR nobody tracks`
- `gives each tracking its own provider-scoped key, thread and delivery record`
- `delays a close's post and its x badge by 3 s in every channel`, and the merged/reopened badge
  cases: the tracking-scoped branches downstream of the shared values, which are the ones a hoist
  can silently break.

## Related

- [Gate delivery idempotency on the delivered marker](gate-delivery-idempotency-on-delivered-marker-not-the-lock.md):
  the keys this loop assigns and why a retry of it cannot double-post.
- [Batch identifier lookups: dedup before concurrent fan-out](batch-identifier-lookups-dedup-before-concurrent-fanout.md):
  the same family, avoiding repeated identical work across a fan-out.
- [Loop to reserve the rate-limit slot](loop-to-reserve-the-rate-limit-slot-not-check-then-sleep-once.md):
  pacing happens in the outbox worker, not in this enqueue loop.

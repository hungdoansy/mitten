---
paths:
  - "apps/bot/src/services/queue/**"
  - "apps/bot/src/services/outbox/**"
  - "apps/bot/src/http/routes/webhooks.ts"
---

# Queues (Bull)

## Two stages: git events, then each channel's outbox

| Queue | Job | Purpose |
| --- | --- | --- |
| `webhook-processing` | `process_webhook` | A verified delivery as it arrived: `{ provider, headers, rawBody (base64) }` |
| `slack-channel-{channelId}` | `deliver_notice` | That channel's outbox: one neutral notice at a time, concurrency 1 |
| `cleanup` | `cleanup` | Daily removal of old jobs and of user activity older than 90 days (repeat cron `0 2 * * *`) |

**Stage 1 (git).** The route (`handleProviderWebhook`) only verifies and enqueues, then answers
200. The worker resolves the adapter by `provider`, parses with `parseWebhook`, and
`processDelivery` (`services/queue/processors.ts`) fans each event out to every tracking of its PR.
It resolves mentions once per event, then queues notices in the tracking's channel outbox, in the
order they must land: `joined` (a first post in the thread), `event`, then `reaction` (the root
badge). It never builds a Slack message. A payload that verifies but does not parse is logged and
dropped: retrying cannot fix it. Webhook job ids are `{provider}:{sha256(body)}`, so a redelivery
dedupes.

**Stage 2 (outbox).** Every channel or thread post mitten makes is a notice
(`services/outbox/types.ts`): `event`, `joined`, `tracked`, `untracked` or `reaction`. Producers
call `enqueueNotice` (`services/outbox/index.ts`): the git stage, `untrack()`, the tracking handler.
`deliverNotice` (`services/outbox/worker.ts`) drops the job while paused or while mitten is off in
the channel, renders it with `renderNotice` (`services/slack/render.ts`), waits for the channel's
slot and posts through `slackSender`. One queue per channel, one job at a time, keeps a thread's posts in order and
paces each channel on its own; one flat queue would let a busy channel hold up the rest and race
posts in a thread.

- Job data is JSON: no `Map`, `Set`, `Date` or `Buffer` in a notice (mention tags travel as pairs).
- A reply to the person who asked (an ephemeral, App Home, a DM) is not a notice: it goes straight
  through `slackSender`, because they are waiting.
- Per-channel queues are created lazily; `registerKnownChannelProcessors()` re-attaches processors
  at boot so a backlog left by a restart drains. A job left in the old `send_message` shape is
  logged and dropped. Job names are snake_case.

## Delivery idempotency rests on the delivered marker, not the lock

A retried job can queue a notice again after its deterministic Bull `jobId` was evicted
(`removeOnComplete`), so each send is idempotent on its own:

1. The notice's `key` (`services/outbox/keys.ts`) is fixed at enqueue and carried on the job:
   - `event`: `{provider}:{deliveryId}:{channelId}:{trackingId}`;
   - `joined` and `reaction`: that key plus `:joined` or `:reaction`;
   - `tracked` and `untracked`: channel, thread, a digest of what it covers, and the time it was
     queued, so a later re-track or re-untrack of the same PRs is a new post.
2. `isDelivered(key)` reads `delivered:{key}`, written only after a successful post. It is the
   authoritative gate; a Redis read error fails open — a rare duplicate beats a drop.
3. `acquireDeliveryLock(key)` (`delivery_lock:{key}`, SET NX, 30 s) is defense in depth only. If it
   is held, skip without throwing; Bull's stalled-job recovery re-runs the send once a dead
   holder's lock lapses. Once it is taken, read `isDelivered` again: another run may have posted and
   released between step 2 and the acquire.
4. Post, `markDelivered`, then release the lock in `finally` with compare-and-delete
   (`delIfEqual`), so a stalled worker cannot clear a newer holder's lock.

A post that lands outside its thread (Slack posts a reply to a deleted thread at the top of the
channel) is deleted, marked delivered, and the thread's trackings stop
(`stopTrackingsInGoneThread`, `services/trackings.ts`). See
`docs/solutions/conventions/gate-delivery-idempotency-on-delivered-marker-not-the-lock.md`.

## Retries

Attempts and backoff come from `config.queue` (3 attempts, exponential). A `reaction` notice treats
Slack's `invalid_name` (the custom emoji was never uploaded), `already_reacted` and `no_reaction`
as success.

import type { ChatPostMessageArguments } from "@slack/web-api"

import { cacheService } from "@/services/cache"
import { isChannelOn, touchChannel } from "@/services/channels"
import { type DeliveryRecord, recordDelivery } from "@/services/deliveries"
import { NOTICE_KIND, REACTION_ACTION, type Notice, type OutboxJob, type PostNotice } from "@/services/outbox/types"
import { pauseService } from "@/services/pause"
import { rateLimiterService } from "@/services/rate-limiter"
import { renderNotice } from "@/services/slack/render"
import { slackSender } from "@/services/slack/sender"
import { stopTrackingsInGoneThread } from "@/services/trackings"
import { logger } from "@/utils/logger"
import { slackErrorCode } from "@/utils/slack"

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const MIN_RATE_LIMIT_RETRY_MS = 50

/**
 * Reserve the per-channel rate-limit slot before sending, sleeping out any active backoff.
 *
 * `checkChannelRateLimit` *acquires* the slot (SET NX PX) when it returns true, and
 * `waitForRateLimit` only *returns* a duration — nothing sleeps unless the caller does.
 * A single check-then-sleep would let the slot expire during the sleep and then send
 * without reserving a fresh one, so a following job in the backlog wakes at the same
 * expiry and sends alongside it — bursts still violate the spacing. Loop until this
 * worker actually reserves the slot. Fails open: a Redis read error makes
 * checkChannelRateLimit return true, so a lone worker reserves immediately and proceeds.
 */
async function respectChannelRateLimit(channelId: string, key: string): Promise<void> {
  for (;;) {
    if (await rateLimiterService.checkChannelRateLimit(channelId)) return

    // Never retry without sleeping. A wait of 0 while the slot was just refused means another
    // worker took it between the two calls, or the read failed; looping at once would hammer
    // Redis (and the log) until the slot frees.
    const waitMs = Math.max(await rateLimiterService.waitForRateLimit(channelId), MIN_RATE_LIMIT_RETRY_MS)
    logger.info("Rate limited for channel, sleeping before retry", { channelId, noticeKey: key, waitMs })
    await sleep(waitMs)
  }
}

/**
 * Send one outbox job: render its notice and post it, or set the root message's badge.
 *
 * Every channel post mitten makes comes through here, one at a time per channel, so posts keep
 * their order and the channel's pacing. While the bot is paused, or mitten is off in the channel,
 * the job is dropped, never replayed.
 */
export async function deliverNotice(job: OutboxJob): Promise<void> {
  if (await pauseService.isPaused()) {
    logger.info("Dropped a notice while paused", { channelId: job.channelId, noticeKind: job.notice.kind })
    return
  }
  // An admin turned mitten off in this channel: dropped the same way, so turning it back on
  // posts what happens next, not a backlog.
  if (!(await isChannelOn(job.channelId))) {
    logger.info("Dropped a notice for a channel mitten is off in", {
      channelId: job.channelId,
      noticeKind: job.notice.kind,
    })
    return
  }
  if (job.notice.kind === NOTICE_KIND.REACTION) return setReaction(job, job.notice)
  return postNotice(job, job.notice)
}

/**
 * Whether a threaded post landed outside its thread. Slack does not fail a reply to a thread
 * that was deleted; it posts at the top of the channel. Then the post is taken back and every
 * tracking on that thread stops, so nothing else lands there.
 */
async function missedThread(
  channelId: string,
  threadTs: string | undefined,
  response: { ts?: string; message?: { thread_ts?: string } }
): Promise<boolean> {
  if (!threadTs || response.message?.thread_ts) return false
  logger.warn("Thread is gone; withdrawing the post and stopping its trackings", { channelId, threadTs })
  try {
    if (response.ts) await slackSender.delete(channelId, response.ts)
  } catch (error) {
    logger.warn("Could not delete a post that missed its thread", { error, channelId })
  }
  await stopTrackingsInGoneThread(channelId, threadTs)
  return true
}

/** Writes a git event's timeline row; other notices have none. */
async function record(job: OutboxJob, outcome: DeliveryRecord["outcome"]): Promise<void> {
  if (!job.delivery || job.notice.kind !== NOTICE_KIND.EVENT) return
  const { provider, deliveryId, providerEventId, trackingId } = job.delivery
  await recordDelivery({
    provider,
    deliveryId,
    trackingId,
    eventType: job.notice.event.type,
    providerEventId,
    channelId: job.channelId,
    threadTs: job.threadTs,
    outcome,
  })
}

/** The delivery's last-known status, kept for a git event only. */
async function setStatus(
  job: OutboxJob,
  status: { status: "DELIVERED"; slackMessageTs?: string } | { status: "FAILED"; errorMessage: string }
): Promise<void> {
  if (!job.delivery) return
  const { deliveryId } = job.delivery
  await cacheService.setDeliveryStatus(deliveryId, {
    deliveryId,
    channelId: job.channelId,
    threadTs: job.threadTs,
    retryCount: 0,
    timestamp: Date.now(),
    ...status,
  })
}

const THREAD_GONE = "The thread was deleted, so the post was withdrawn and tracking stopped"

async function postNotice(job: OutboxJob, notice: PostNotice): Promise<void> {
  const { key, channelId, threadTs } = job

  // The delivered mark is the authoritative gate (.claude/rules/queue-patterns.md): a retry of the
  // job that queued this one may queue it again after its Bull job id was evicted.
  if (await cacheService.isDelivered(key)) {
    logger.info("Skipping an already-delivered notice", { noticeKey: key, channelId })
    return
  }

  // Defense in depth: a held lock means another worker owns this exact send. Skip without
  // throwing; if that holder died, Bull's stalled-job recovery re-runs this once the lock lapses.
  const lockToken = await cacheService.acquireDeliveryLock(key)
  if (!lockToken) {
    logger.info("Delivery lock held by another worker; skipping to avoid a duplicate", { noticeKey: key, channelId })
    return
  }

  try {
    // Another run can post, mark delivered and release the lock between the first check and the acquire.
    if (await cacheService.isDelivered(key)) {
      logger.info("Delivered while waiting for the lock; skipping", { noticeKey: key, channelId })
      return
    }

    const message = renderNotice(notice)
    await respectChannelRateLimit(channelId, key)

    const args: ChatPostMessageArguments = {
      channel: channelId,
      text: message.text,
      unfurl_links: false,
      ...(message.blocks && { blocks: message.blocks }),
      ...(message.attachments && { attachments: message.attachments }),
      ...(threadTs && { thread_ts: threadTs }),
      // A linked user's comment, review, merge or close posts under their Slack name and avatar
      // (`chat:write.customize`); Slack still marks it as sent by the app.
      ...(message.sender && {
        username: message.sender.username,
        ...(message.sender.iconUrl && { icon_url: message.sender.iconUrl }),
      }),
    }

    const response = await slackSender.post(args)
    // Marked delivered either way: the thread is gone, and a retry would only land in the channel again.
    if (await missedThread(channelId, threadTs, response)) {
      await Promise.all([cacheService.markDelivered(key), record(job, { status: "FAILED", errorMessage: THREAD_GONE })])
      return
    }

    // Marked only after Slack accepted the post, so a retry sees it and skips the duplicate.
    await Promise.all([
      cacheService.markDelivered(key),
      setStatus(job, { status: "DELIVERED", ...(response.ts && { slackMessageTs: response.ts }) }),
      record(job, { status: "DELIVERED", slackMessageTs: response.ts }),
    ])
    await touchChannel(channelId)
    logger.info("Notice posted", {
      noticeKey: key,
      noticeKind: notice.kind,
      channelId,
      threadTs,
      messageTs: response.ts,
    })
  } catch (error) {
    logger.error("Failed to post a notice", { error, noticeKey: key, noticeKind: notice.kind, channelId })
    const errorMessage = error instanceof Error ? error.message : "Unknown error"
    await Promise.all([
      setStatus(job, { status: "FAILED", errorMessage }),
      record(job, { status: "FAILED", errorMessage }),
    ])
    throw error
  } finally {
    await cacheService.releaseDeliveryLock(key, lockToken)
  }
}

/** Slack's answers for adding a reaction that is already there, or removing one that is not. */
const ALREADY_IN_STATE: ReadonlySet<string> = new Set(["already_reacted", "no_reaction"])

/**
 * The root message's state badge. Already in the wanted state counts as done, and so does a
 * workspace that never uploaded the custom emoji (`invalid_name`): retrying cannot upload it, and
 * the thread already says what happened.
 */
async function setReaction(
  job: OutboxJob,
  notice: Extract<Notice, { kind: typeof NOTICE_KIND.REACTION }>
): Promise<void> {
  const { channelId } = job
  const { action, messageTs, emoji } = notice
  try {
    await respectChannelRateLimit(channelId, job.key)
    if (action === REACTION_ACTION.ADD) await slackSender.addReaction(channelId, messageTs, emoji)
    else await slackSender.removeReaction(channelId, messageTs, emoji)
    logger.info("Reaction set", { channelId, messageTs, emoji, action })
  } catch (error) {
    const code = slackErrorCode(error) ?? ""
    if (code === "invalid_name") {
      logger.warn("Reaction emoji is not in this workspace; skipping the badge", { emoji, channelId })
      return
    }
    if (ALREADY_IN_STATE.has(code)) {
      logger.info("Reaction already in the wanted state", { channelId, messageTs, emoji, action })
      return
    }
    logger.error("Reaction update failed", { error, channelId, messageTs, emoji, action })
    throw error
  }
}

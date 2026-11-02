import type Queue from "bull"

import type { ParsedDelivery, PrEvent, ProviderKind } from "@/providers/types"
import { type TrackedPR, cacheService } from "@/services/cache"
import { resolveActor, resolveLinkedSlackMention, resolveMentionedUsers } from "@/services/mentions"
import { eventKey, joinedKey, reactionKey } from "@/services/outbox/keys"
import type { Notice, NoticeMentions, OutboxJob } from "@/services/outbox/types"
import { logger } from "@/utils/logger"

/** Closes and reopens wait this long, so comments that arrive alongside them post first. */
const CLOSE_DELAY_MS = 3000

/**
 * The git stage: fan one parsed delivery out to every Slack thread tracking its PR. Resolves the
 * people in each event once, then queues neutral notices in each tracking's channel outbox, in the
 * order they must land: someone's join notice, the event, then the root message's badge. Building
 * the Slack message is the outbox worker's job (`services/outbox/worker.ts`).
 */
export async function processDelivery(
  provider: ProviderKind,
  delivery: ParsedDelivery,
  deps: {
    enqueueNotice: (job: OutboxJob, extraDelayMs?: number) => Promise<void>
    /** The adapter's `confirmEvent`, when it has one. */
    confirmEvent?: (event: PrEvent) => Promise<PrEvent | null>
  }
): Promise<void> {
  const { deliveryId } = delivery
  if (delivery.events.length === 0) {
    logger.info(`No events in delivery, skipping: ${deliveryId}`, { provider })
    return
  }

  // Resolved once per job: a delivery's events share their actor more often than not.
  const actorCache = new Map<string, ReturnType<typeof resolveActor>>()
  const actorFor = (event: PrEvent) => {
    const key = `${event.actor.providerUserId}|${event.actor.username}`
    if (!actorCache.has(key)) {
      actorCache.set(key, resolveActor(provider, event.ref.host, event.actor.providerUserId, event.actor.username))
    }
    return actorCache.get(key)!
  }

  // A linked author is cc'd on someone else's review or comment; never on their own.
  const authorMentionFor = async (event: PrEvent): Promise<{ author?: string }> => {
    if (event.type !== "reviewed" && event.type !== "commented") return {}
    if (!event.authorId || event.authorId === event.actor.providerUserId) return {}
    const author = await resolveLinkedSlackMention(provider, event.ref.host, event.authorId)
    return author ? { author } : {}
  }

  // Linked people the body @-mentions are tagged in it, as the host would notify them.
  const bodyMentionsFor = async (event: PrEvent): Promise<Map<string, string>> => {
    if (event.type !== "reviewed" && event.type !== "commented") return new Map()
    return resolveMentionedUsers(provider, event.ref.host, event.mentioned ?? [])
  }

  // A person's first post in a thread is announced, as mitten, just before it. Whoever asked for
  // the review is already there, and a bot never joins.
  const joinsThread = async (
    event: PrEvent,
    trackedPR: TrackedPR,
    actor: Awaited<ReturnType<typeof resolveActor>>
  ): Promise<boolean> => {
    if (event.actor.bot || !trackedPR.messageTs) return false
    if (actor.slackUserId && actor.slackUserId === trackedPR.createdByUserId) return false
    const participant = `${provider}:${event.ref.host}:${event.actor.providerUserId || event.actor.username}`
    return cacheService.joinThread(trackedPR.channelId, trackedPR.messageTs, participant)
  }

  for (const parsed of delivery.events) {
    const trackedPRs = await cacheService.getTrackedPRs(parsed.ref)
    if (trackedPRs.length === 0) {
      logger.info(`No tracked PRs found for PR: ${parsed.ref.url}`)
      continue
    }
    // Only a tracked PR's events are read back from the host: the rest post nothing anyway.
    const event = deps.confirmEvent ? await deps.confirmEvent(parsed) : parsed
    if (!event) continue

    logger.info(`Found ${trackedPRs.length} tracked PR entries for ${event.ref.url}`, {
      trackedPRs: trackedPRs.map((pr) => ({
        id: pr.id,
        channelId: pr.channelId,
        threadTs: pr.threadTs,
        messageTs: pr.messageTs,
      })),
    })

    // These depend only on the event, not on the tracking, so compute them once.
    const actor = await actorFor(event)
    const { mention, sender } = actor
    const inBody = await bodyMentionsFor(event)
    const author = await authorMentionFor(event)
    // An author the body already tags needs no cc as well.
    const ccAuthor = author.author && ![...inBody.values()].includes(author.author) ? author : {}
    const mentions: NoticeMentions = {
      actor: mention,
      ...(sender && { sender }),
      ...ccAuthor,
      ...(inBody.size && { inBody: [...inBody] }),
    }
    const extraDelay = event.type === "closed" || event.type === "reopened" ? CLOSE_DELAY_MS : 0

    for (const trackedPR of trackedPRs) {
      const key = eventKey(provider, deliveryId, trackedPR.channelId, trackedPR.id)
      const sharedThread = (await cacheService.countTrackedInThread(trackedPR.channelId, trackedPR.messageTs)) > 1
      const queue = (notice: Notice, noticeKey: string, extra: Partial<OutboxJob> = {}) =>
        deps.enqueueNotice({ key: noticeKey, channelId: trackedPR.channelId, notice, ...extra }, extraDelay)
      const thread = trackedPR.threadTs ? { threadTs: trackedPR.threadTs } : {}

      if (await joinsThread(event, trackedPR, actor)) {
        await queue({ kind: "joined", mention }, joinedKey(key), thread)
      }

      await queue({ kind: "event", event, mentions, sharedThread }, key, {
        ...thread,
        delivery: {
          provider,
          deliveryId,
          providerEventId: delivery.providerEventId,
          trackingId: trackedPR.id,
          prUrl: event.ref.url,
        },
      })

      const badge = rootReaction(event.type)
      if (badge && trackedPR.messageTs) {
        await queue({ kind: "reaction", ...badge, messageTs: trackedPR.messageTs }, reactionKey(key))
      }

      logger.info("Notices queued for a tracking", { channelId: trackedPR.channelId, trackingId: trackedPR.id })
    }
  }
}

/** The root message's state badge: merged adds :pr-merged:, closed adds :x:, reopened takes :x: away. */
function rootReaction(type: PrEvent["type"]): { action: "add" | "remove"; emoji: string } | undefined {
  if (type === "merged") return { action: "add", emoji: "pr-merged" }
  if (type === "closed") return { action: "add", emoji: "x" }
  if (type === "reopened") return { action: "remove", emoji: "x" }
  return undefined
}

export async function runCleanup(queues: Queue.Queue<any>[]): Promise<void> {
  for (const queue of queues) {
    try {
      await queue.clean(24 * 60 * 60 * 1000, "completed") // Remove completed jobs older than 24h
      await queue.clean(7 * 24 * 60 * 60 * 1000, "failed") // Remove failed jobs older than 7 days
    } catch (error) {
      logger.error("Queue cleanup error", { error, queueName: queue.name })
    }
  }
}

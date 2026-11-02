import type { Prisma } from "@mitten/db"

import { prismaClient } from "@/database/prisma"
import { refFromColumns, refKey } from "@/providers/types"
import { cacheService } from "@/services/cache"
import { logger } from "@/utils/logger"

/**
 * Which trackings to stop. The Untrack shortcut points at one message, so it matches on that
 * message's own ts. `/mitten untrack` and `@mitten untrack` run inside a thread, so they match
 * every tracking whose root message *or* thread is that thread. The console names trackings by id.
 */
/**
 * Which trackings an untrack covers. `createdBy` narrows a Slack untrack to the trackings that
 * person started: what someone may still stop where they may not track.
 */
export type UntrackScope =
  | { channelId: string; messageTs: string; createdBy?: string }
  | { channelId: string; threadTs: string; createdBy?: string }
  | { trackingIds: number[] }

export function trackingWhere(scope: UntrackScope): Prisma.PRTrackingWhereInput {
  if ("trackingIds" in scope) return { id: { in: scope.trackingIds }, trackingStatus: "TRACKING" }
  const createdBy = scope.createdBy ? { createdByUserId: scope.createdBy } : {}
  if ("messageTs" in scope) {
    return { channelId: scope.channelId, messageTs: scope.messageTs, trackingStatus: "TRACKING", ...createdBy }
  }
  return {
    channelId: scope.channelId,
    trackingStatus: "TRACKING",
    OR: [{ messageTs: scope.threadTs }, { threadTs: scope.threadTs }],
    ...createdBy,
  }
}

/** Mark the matching trackings STOPPED and drop each PR's cached lookup. */
export async function stopTrackings(where: Prisma.PRTrackingWhereInput) {
  const trackedPRs = await prismaClient.pRTracking.findMany({ where })
  if (trackedPRs.length === 0) return { trackedPRs, uniqueRefs: [] }

  await prismaClient.pRTracking.updateMany({
    where,
    data: { trackingStatus: "STOPPED", updatedAt: new Date() },
  })

  // One cache entry per PR, however many messages tracked it.
  const uniqueRefs = [...new Map(trackedPRs.map((pr) => [refKey(refFromColumns(pr)), refFromColumns(pr)])).values()]
  for (const ref of uniqueRefs) {
    await cacheService.onPRTrackingChanged(ref)
  }
  return { trackedPRs, uniqueRefs }
}

/**
 * Stop, without a word, every tracking whose thread Slack no longer has: the whole conversation
 * was deleted, so there is nowhere to confirm in. Slack posts a reply to a missing thread at the
 * top of the channel instead of failing, so every later event would land there. Returns how many
 * stopped.
 */
export async function stopTrackingsInGoneThread(channelId: string, threadTs: string): Promise<number> {
  const { trackedPRs, uniqueRefs } = await stopTrackings(trackingWhere({ channelId, threadTs }))
  if (trackedPRs.length > 0) {
    logger.info("Stopped tracking PRs whose thread is gone", {
      channelId,
      threadTs,
      prCount: trackedPRs.length,
      prUrls: uniqueRefs.map((ref) => ref.url),
    })
  }
  return trackedPRs.length
}

/**
 * React to a deleted message. A tracked message deleted, outright or left as a "This message was
 * deleted" placeholder over its replies, stops its trackings quietly. A deleted "Now tracking"
 * reply was the thread anchor of trackings made before posts anchored on the root; they move to
 * the root, which still holds the thread.
 */
export async function onMessageDeleted(channelId: string, deletedTs: string): Promise<void> {
  const { trackedPRs, uniqueRefs } = await stopTrackings(trackingWhere({ channelId, messageTs: deletedTs }))
  if (trackedPRs.length > 0) {
    logger.info("Stopped tracking PRs whose message was deleted", {
      channelId,
      messageTs: deletedTs,
      prUrls: uniqueRefs.map((ref) => ref.url),
    })
    return
  }

  const anchored = await prismaClient.pRTracking.findMany({
    where: { channelId, threadTs: deletedTs, trackingStatus: "TRACKING", NOT: { messageTs: deletedTs } },
  })
  for (const tracking of anchored) {
    await prismaClient.pRTracking.update({ where: { id: tracking.id }, data: { threadTs: tracking.messageTs } })
  }
  const refs = [...new Map(anchored.map((pr) => [refKey(refFromColumns(pr)), refFromColumns(pr)])).values()]
  for (const ref of refs) {
    await cacheService.onPRTrackingChanged(ref)
  }
  if (anchored.length > 0) {
    logger.info("Moved trackings to their root after the anchor reply was deleted", {
      channelId,
      threadTs: deletedTs,
      prCount: anchored.length,
    })
  }
}

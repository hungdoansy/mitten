import { randomUUID } from "node:crypto"

import type { PRTracking } from "@mitten/db"

import { prismaClient } from "@/database/prisma"
import { type PrRef, type ProviderKind, providerColumn, providerKind } from "@/providers/types"
import { logger } from "@/utils/logger"

import { redisService } from "@/services/redis"

type OptionalColumn = "channelName" | "messageTs" | "threadTs" | "createdByUserId"

/** An active tracking as callers get it: the provider as its adapter kind, empty columns absent. */
export type TrackedPR = Omit<PRTracking, OptionalColumn | "provider"> & { provider: ProviderKind } & {
  [column in OptionalColumn]?: string
}

export interface DeliveryStatus {
  deliveryId: string
  status: "PENDING" | "DELIVERED" | "FAILED" | "RETRYING"
  channelId?: string
  threadTs?: string
  slackMessageTs?: string
  errorMessage?: string
  retryCount: number
  timestamp: number
}

const MINUTE = 60
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const TTL = {
  trackedPrs: 5 * MINUTE,
  versionStamp: HOUR,
  delivery: DAY,
  // Longer than a slow Slack post, so the lease never runs out mid-send; about Bull's stalled-job
  // check, so a crashed holder's lease is gone by the time Bull hands its job to someone else.
  deliveryLock: 30,
  // Each event pushes it back: only a thread silent for half a year forgets who has joined.
  threadParticipants: 180 * DAY,
}

/** Present from the moment a thread is opened, so joining can tell an opened thread from any other. */
const OPENED = "~open"

const keyOf = {
  version: (kind: string) => `cache_version:${kind}`,
  trackedPrsPrefix: (ref: PrRef) => `tracked_prs:${ref.kind}:${ref.host}:${ref.repoPath}:${ref.number}`,
  participants: (channelId: string, messageTs: string) => `thread_participants:${channelId}:${messageTs}`,
  deliveryStatus: (deliveryId: string) => `delivery_status:${deliveryId}`,
  deliveryLock: (messageKey: string) => `delivery_lock:${messageKey}`,
  delivered: (messageKey: string) => `delivered:${messageKey}`,
}

/**
 * The shape both the database path and the cache path hand out. It has to be built before the
 * write: a hit replays the stored JSON as is, so caching raw rows would turn `undefined` into
 * `null` from the second read on, and a null `thread_ts` reaches Slack where an absent one would not.
 */
function toTrackedPR(row: PRTracking): TrackedPR {
  return {
    ...row,
    provider: providerKind(row.provider),
    channelName: row.channelName || undefined,
    messageTs: row.messageTs || undefined,
    threadTs: row.threadTs || undefined,
    createdByUserId: row.createdByUserId || undefined,
  }
}

export class CacheService {
  private static instance: CacheService

  private constructor() {}

  public static getInstance(): CacheService {
    CacheService.instance ??= new CacheService()
    return CacheService.instance
  }

  /** Active trackings of one PR, by identity, so every spelling of its URL finds the same ones. */
  public async getTrackedPRs(ref: PrRef): Promise<TrackedPR[]> {
    const key = `${keyOf.trackedPrsPrefix(ref)}:${await this.versionOf("tracked_prs")}`
    const hit = await redisService.getJSON<TrackedPR[]>(key)
    if (hit) return hit

    let rows: PRTracking[]
    try {
      rows = await prismaClient.pRTracking.findMany({
        where: {
          provider: providerColumn(ref.kind),
          host: ref.host,
          repoPath: ref.repoPath,
          number: ref.number,
          trackingStatus: "TRACKING",
        },
      })
    } catch (error) {
      // An empty answer would tell the webhook worker nobody tracks this PR, and it would finish
      // the job and lose the event. Throwing gets Bull to retry; delivered markers stop repeats.
      logger.error("Could not load a PR's trackings", { error, prUrl: ref.url })
      throw error
    }

    const trackings = rows.map(toTrackedPR)
    await redisService.setJSON(key, trackings, TTL.trackedPrs)
    return trackings
  }

  /**
   * How many PRs a thread tracks, so a post in a shared thread can name its PR. Answers 1 when it
   * cannot tell, which at worst leaves that name off.
   */
  public async countTrackedInThread(channelId: string, messageTs: string | undefined): Promise<number> {
    if (!messageTs) return 1
    try {
      return await prismaClient.pRTracking.count({ where: { channelId, messageTs, trackingStatus: "TRACKING" } })
    } catch (error) {
      logger.error("Could not count a thread's trackings", { error, channelId })
      return 1
    }
  }

  /**
   * Called when a thread gets its first tracked PR. Only opened threads announce joins, so one
   * that predates this, or whose set expired, does not suddenly greet everyone already in it.
   */
  public async openThreadParticipants(channelId: string, messageTs: string): Promise<void> {
    await redisService.saddWithTtl(keyOf.participants(channelId, messageTs), TTL.threadParticipants, OPENED)
  }

  /** True the first time `participant` shows up in an opened thread. A Redis failure means false. */
  public async joinThread(channelId: string, messageTs: string, participant: string): Promise<boolean> {
    return redisService.saddIfExists(keyOf.participants(channelId, messageTs), participant, TTL.threadParticipants)
  }

  public async setDeliveryStatus(deliveryId: string, status: DeliveryStatus): Promise<void> {
    await redisService.setJSON(keyOf.deliveryStatus(deliveryId), status, TTL.delivery)
  }

  /**
   * A token when this caller now holds the send's lease, `null` when another worker does (skip
   * the post). When Redis cannot answer, the caller gets a token anyway: one worker posting
   * without a lease beats nobody posting. Hand the token back to `releaseDeliveryLock`.
   */
  public async acquireDeliveryLock(messageKey: string): Promise<string | null> {
    const token = randomUUID()
    try {
      const won = await redisService.setnxStrict(keyOf.deliveryLock(messageKey), token, TTL.deliveryLock)
      return won ? token : null
    } catch (error) {
      logger.error("Delivery lock unavailable, sending without it", { error, messageKey })
      return token
    }
  }

  /** Drops the lease only if `token` still holds it, never one a later worker took over. */
  public async releaseDeliveryLock(messageKey: string, token: string): Promise<void> {
    await redisService.delIfEqual(keyOf.deliveryLock(messageKey), token)
  }

  /**
   * Whether this send already reached Slack. This marker, not the lock, is what makes a retried
   * job safe to run again. An unreadable marker counts as not delivered: a rare repeat post is
   * better than a lost one.
   */
  public async isDelivered(messageKey: string): Promise<boolean> {
    try {
      return (await redisService.getStrict(keyOf.delivered(messageKey))) !== null
    } catch (error) {
      logger.error("Could not read a delivered marker", { error, messageKey })
      return false
    }
  }

  public async markDelivered(messageKey: string): Promise<void> {
    await redisService.set(keyOf.delivered(messageKey), "1", TTL.delivery)
  }

  /**
   * Makes every reader miss at once by moving the version stamp, then clears out this PR's entries
   * under older stamps. Best effort: a failure here leaves stale entries to expire on their own.
   */
  public async invalidateTrackedPRs(ref: PrRef): Promise<void> {
    await this.bumpVersion("tracked_prs")
    try {
      // SCAN: this runs on every tracking change, and KEYS would stall the queues and the rate
      // limiter that share this Redis.
      const stale = await redisService.scanKeys(`${keyOf.trackedPrsPrefix(ref)}:*`)
      if (stale.length === 0) return
      await redisService.getClient().del(...stale)
      logger.info("Cleared cached trackings", { prUrl: ref.url, keyCount: stale.length })
    } catch (error) {
      logger.error("Could not clear cached trackings", { error, prUrl: ref.url })
    }
  }

  public async onPRTrackingChanged(ref: PrRef): Promise<void> {
    await this.invalidateTrackedPRs(ref)
  }

  private async versionOf(kind: string): Promise<number> {
    try {
      const stamp = await redisService.get(keyOf.version(kind))
      return stamp ? Number.parseInt(stamp, 10) : 0
    } catch (error) {
      logger.error("Could not read a cache version", { error, cacheKind: kind })
      return 0
    }
  }

  private async bumpVersion(kind: string): Promise<void> {
    try {
      await redisService.set(keyOf.version(kind), String(Date.now()), TTL.versionStamp)
    } catch (error) {
      logger.error("Could not move a cache version", { error, cacheKind: kind })
    }
  }
}

export const cacheService = CacheService.getInstance()

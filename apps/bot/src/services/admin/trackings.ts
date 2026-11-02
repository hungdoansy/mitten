import {
  type ChannelRef,
  type PrQuery,
  type Provider,
  QUIET_AFTER_DAYS,
  TIMELINE_LIMIT,
  type TrackingDetail,
  type TrackingList,
  type TrackingStatus,
  safeExternalUrl,
} from "@mitten/wire"
import type { Prisma } from "@mitten/db"

import { prismaClient } from "@/database/prisma"
import { readStaleCheck } from "@/services/admin/status"
import { MAX_NAME_LOOKUPS, resolveChannelNames, resolveUsers, usersNamed } from "@/services/admin/slack-lookup"

const DAY_MS = 24 * 60 * 60 * 1000

/** "Stop all" covers at most this many; more at once is a script, not a click. */
export const MAX_STOP_BATCH = 500

export interface TrackingFilter {
  query: PrQuery | null
  provider: Provider | null
  channel: string | null
  status: TrackingStatus | null
  quiet: boolean
  stale: boolean
  /** Only the trackings this Slack user started. */
  startedBy: string | null
  page: number
  size: number
}

/**
 * `GET /admin/trackings`: every tracking the filter matches, a page at a time.
 *
 * Quiet means still tracking with nothing posted and nothing changed in `QUIET_AFTER_DAYS`. Stale
 * means the last check against the hosts found the PR merged or closed; still-tracking rows only,
 * so a row stopped since the check drops out.
 */
export async function listTrackings(filter: TrackingFilter, now = Date.now()): Promise<TrackingList> {
  const { query, provider, channel, status, quiet, stale, startedBy, page, size } = filter
  const staleCheck = stale ? await readStaleCheck().catch(() => null) : null
  const quietSince = new Date(now - QUIET_AFTER_DAYS * DAY_MS)

  const where: Prisma.PRTrackingWhereInput = {
    ...(query ? await queryMatch(query) : {}),
    ...(provider ? { provider } : {}),
    ...(channel ? { channelId: channel } : {}),
    ...(startedBy ? { createdByUserId: startedBy } : {}),
    ...(status ? { trackingStatus: status } : {}),
    ...(quiet
      ? {
          trackingStatus: "TRACKING",
          updatedAt: { lt: quietSince },
          deliveries: { none: { createdAt: { gte: quietSince } } },
        }
      : {}),
    ...(stale ? { trackingStatus: "TRACKING", id: { in: staleCheck?.stale.map((s) => s.trackingId) ?? [] } } : {}),
  }

  const [total, rows, stoppable, channelRows] = await Promise.all([
    prismaClient.pRTracking.count({ where }),
    prismaClient.pRTracking.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      skip: (page - 1) * size,
      take: size,
      select: {
        id: true,
        url: true,
        provider: true,
        repoPath: true,
        number: true,
        trackingStatus: true,
        channelId: true,
        channelName: true,
        threadTs: true,
        updatedAt: true,
        deliveries: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
      },
    }),
    // For "stop all": every still-tracking row the filter matches, not only this page.
    quiet || stale
      ? prismaClient.pRTracking.findMany({
          where: { ...where, trackingStatus: "TRACKING" },
          select: { id: true },
          take: MAX_STOP_BATCH,
        })
      : Promise.resolve([]),
    // The channel filter's choices: every channel anything was ever tracked in.
    prismaClient.pRTracking.findMany({
      distinct: ["channelId"],
      select: { channelId: true, channelName: true },
      orderBy: { channelId: "asc" },
      take: 500,
    }),
  ])

  // Only the channels with no stored name cost a Slack call.
  const unnamed = [...rows, ...channelRows].filter((row) => !row.channelName).map((row) => row.channelId)
  const lookup = await resolveChannelNames(unnamed)
  const channelRef = (row: { channelId: string; channelName: string | null }): ChannelRef => ({
    id: row.channelId,
    name: row.channelName ?? lookup.names.get(row.channelId) ?? null,
  })
  const closedAs = new Map(staleCheck?.stale.map((s) => [s.trackingId, s.state]))

  return {
    total,
    page,
    size,
    rows: rows.map((row) => ({
      id: row.id,
      provider: row.provider,
      repoPath: row.repoPath,
      number: row.number,
      url: safeExternalUrl(row.url),
      trackingStatus: row.trackingStatus,
      channel: channelRef(row),
      threadTs: row.threadTs,
      updatedAt: row.updatedAt.getTime(),
      lastPostAt: row.deliveries[0]?.createdAt.getTime() ?? null,
      closedAs: closedAs.get(row.id) ?? null,
    })),
    channels: channelRows.map(channelRef).sort((a, b) => (a.name ?? a.id).localeCompare(b.name ?? b.id)),
    stopIds: stoppable.map((row) => row.id),
    staleCheck,
    slackUnavailable: lookup.unavailable,
  }
}

/**
 * The search box's condition. A URL or `owner/repo#12` finds that PR; a bare number finds that
 * number in any repository; text matches the repository path, the channel's name or id, and who
 * tracked it, by Slack name or id.
 */
async function queryMatch(query: PrQuery): Promise<Prisma.PRTrackingWhereInput> {
  if (query.kind === "pr") return { repoPath: query.repoPath, number: query.number }
  if (query.kind === "number") return { number: query.number }

  const { text } = query
  // Only ids are stored, so a name means asking Slack about each distinct person who tracked one.
  const creators = await prismaClient.pRTracking.findMany({
    where: { createdByUserId: { not: null } },
    distinct: ["createdByUserId"],
    select: { createdByUserId: true },
    take: MAX_NAME_LOOKUPS,
  })
  const named = await usersNamed(
    creators.flatMap((row) => (row.createdByUserId ? [row.createdByUserId] : [])),
    text
  )
  return {
    OR: [
      // `repo_path` is stored lowercase, so a lowercased substring matches any casing typed.
      { repoPath: { contains: text.toLowerCase() } },
      { channelName: { contains: text.replace(/^#/, ""), mode: "insensitive" } },
      { channelId: text.toUpperCase() },
      { createdByUserId: { in: [...named, text.toUpperCase()] } },
    ],
  }
}

/** `GET /admin/trackings/:id`; null when there is no such tracking. */
export async function trackingDetail(id: number): Promise<TrackingDetail | null> {
  const tracking = await prismaClient.pRTracking.findUnique({
    where: { id },
    include: { deliveries: { orderBy: { createdAt: "desc" }, take: TIMELINE_LIMIT } },
  })
  if (!tracking) return null

  const [channels, people, totals] = await Promise.all([
    tracking.channelName ? Promise.resolve(null) : resolveChannelNames([tracking.channelId]),
    tracking.createdByUserId ? resolveUsers([tracking.createdByUserId]) : Promise.resolve(null),
    prismaClient.messageDelivery.groupBy({ by: ["deliveryStatus"], where: { trackingId: id }, _count: { _all: true } }),
  ])
  const count = (status: string) => totals.find((t) => t.deliveryStatus === status)?._count._all ?? 0

  return {
    id: tracking.id,
    provider: tracking.provider,
    host: tracking.host,
    repoPath: tracking.repoPath,
    number: tracking.number,
    url: safeExternalUrl(tracking.url),
    trackingStatus: tracking.trackingStatus,
    channel: {
      id: tracking.channelId,
      name: tracking.channelName ?? channels?.names.get(tracking.channelId) ?? null,
    },
    threadTs: tracking.threadTs,
    createdAt: tracking.createdAt.getTime(),
    createdBy: tracking.createdByUserId
      ? { id: tracking.createdByUserId, person: people?.byId.get(tracking.createdByUserId) ?? null }
      : null,
    delivered: count("DELIVERED"),
    failed: count("FAILED"),
    timeline: tracking.deliveries.map((post) => ({
      id: post.id,
      eventType: post.eventType,
      deliveryStatus: post.deliveryStatus,
      errorMessage: post.errorMessage,
      retryCount: post.retryCount,
      createdAt: post.createdAt.getTime(),
      updatedAt: post.updatedAt.getTime(),
    })),
  }
}

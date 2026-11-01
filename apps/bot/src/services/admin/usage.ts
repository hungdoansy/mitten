import { USAGE_DAYS as DAYS, USAGE_WEEKS as WEEKS, type Usage, VN_TIME_ZONE } from "@mitten/wire"

import { prismaClient } from "@/database/prisma"
import { resolveChannelNames } from "@/services/admin/slack-lookup"

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * `GET /admin/usage`: trackings started per week, posts per day by outcome, and the busiest
 * repositories, channels and event kinds. Weeks and days are cut in Vietnam time.
 */
export async function usage(now = Date.now()): Promise<Usage> {
  const weeksSince = new Date(now - WEEKS * 7 * DAY_MS)
  const daysSince = new Date(now - DAYS * DAY_MS)
  const monthSince = new Date(now - 30 * DAY_MS)

  const [weekly, daily, repos, channels, events] = await Promise.all([
    prismaClient.$queryRaw<{ bucket: Date; count: bigint }[]>`
      SELECT date_trunc('week', created_at AT TIME ZONE ${VN_TIME_ZONE}) AS bucket, count(*) AS count
      FROM pr_trackings WHERE created_at >= ${weeksSince} GROUP BY 1`,
    prismaClient.$queryRaw<{ bucket: Date; status: string; count: bigint }[]>`
      SELECT date_trunc('day', created_at AT TIME ZONE ${VN_TIME_ZONE}) AS bucket,
             delivery_status::text AS status, count(*) AS count
      FROM message_deliveries WHERE created_at >= ${daysSince} GROUP BY 1, 2`,
    prismaClient.pRTracking.groupBy({
      by: ["provider", "repoPath"],
      _count: { _all: true },
      orderBy: { _count: { id: "desc" } },
      take: 8,
    }),
    prismaClient.pRTracking.groupBy({
      by: ["channelId"],
      _count: { _all: true },
      _max: { channelName: true },
      orderBy: { _count: { id: "desc" } },
      take: 8,
    }),
    prismaClient.messageDelivery.groupBy({
      by: ["eventType"],
      where: { createdAt: { gte: monthSince } },
      _count: { _all: true },
      orderBy: { _count: { id: "desc" } },
    }),
  ])

  const { names } = await resolveChannelNames(channels.filter((c) => !c._max.channelName).map((c) => c.channelId))

  return {
    weekly: weekly.map((r) => ({ bucket: r.bucket.getTime(), count: Number(r.count) })),
    daily: daily.map((r) => ({ bucket: r.bucket.getTime(), status: r.status, count: Number(r.count) })),
    repos: repos.map((r) => ({ provider: r.provider, repoPath: r.repoPath, count: r._count._all })),
    channels: channels.map((c) => ({
      channel: { id: c.channelId, name: c._max.channelName ?? names.get(c.channelId) ?? null },
      count: c._count._all,
    })),
    events: events.map((e) => ({ eventType: e.eventType, count: e._count._all })),
  }
}

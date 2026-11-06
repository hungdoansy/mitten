import { type Overview, PROVIDER_COLUMNS, type Provider, QUIET_AFTER_DAYS } from "@mitten/wire"

import { prismaClient } from "@/database/prisma"
import { queueCounts } from "@/services/admin/queues"
import { healthChecks, readStaleCheck } from "@/services/admin/status"
import { pauseService } from "@/services/pause"

const DAY_MS = 24 * 60 * 60 * 1000

/** `GET /admin/overview`: the counts and recent posts on the console's first page. */
export async function overview(now = Date.now()): Promise<Overview> {
  const quietSince = new Date(now - QUIET_AFTER_DAYS * DAY_MS)
  const dayAgo = new Date(now - DAY_MS)

  const [checks, queues, staleCheck, tracking, allTracked, links, posted24h, failed24h, quiet, recent] =
    await Promise.all([
      healthChecks(),
      queueCounts().catch(() => null),
      readStaleCheck().catch(() => null),
      prismaClient.pRTracking.count({ where: { trackingStatus: "TRACKING" } }),
      prismaClient.pRTracking.count(),
      prismaClient.accountLink.groupBy({ by: ["provider"], _count: { _all: true } }),
      prismaClient.messageDelivery.count({ where: { deliveryStatus: "DELIVERED", updatedAt: { gte: dayAgo } } }),
      prismaClient.messageDelivery.count({ where: { deliveryStatus: "FAILED", updatedAt: { gte: dayAgo } } }),
      prismaClient.pRTracking.count({
        where: {
          trackingStatus: "TRACKING",
          updatedAt: { lt: quietSince },
          deliveries: { none: { createdAt: { gte: quietSince } } },
        },
      }),
      prismaClient.messageDelivery.findMany({
        orderBy: { updatedAt: "desc" },
        take: 8,
        include: { tracking: { select: { id: true, provider: true, repoPath: true, number: true } } },
      }),
    ])

  const linked = (provider: Provider) => links.find((row) => row.provider === provider)?._count._all ?? 0

  return {
    checks,
    paused: await pauseService.state(),
    failedJobs: queues ? queues.reduce((sum, q) => sum + q.failed, 0) : null,
    staleCheck: staleCheck
      ? { checkedAt: staleCheck.checkedAt, stale: new Set(staleCheck.stale.map((s) => s.trackingId)).size }
      : null,
    tracking,
    allTracked,
    linked: Object.fromEntries(PROVIDER_COLUMNS.map((column) => [column, linked(column)])) as Overview["linked"],
    posted24h,
    failed24h,
    quiet,
    recent: recent.map((post) => ({
      id: post.id,
      eventType: post.eventType,
      deliveryStatus: post.deliveryStatus,
      errorMessage: post.errorMessage,
      retryCount: post.retryCount,
      createdAt: post.createdAt.getTime(),
      updatedAt: post.updatedAt.getTime(),
      tracking: post.tracking,
    })),
  }
}

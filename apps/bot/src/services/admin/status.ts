import type { BotStatus, ChannelRef, Health, HealthCheck, StaleCheck, WebhookSeen } from "@mitten/wire"

import { config } from "@/config"
import { STALE_CHECK_KEY, lastWebhookKey } from "@/constants/admin"
import { prismaClient } from "@/database/prisma"
import { failedJobs, queueCounts } from "@/services/admin/queues"
import { resolveChannelNames } from "@/services/admin/slack-lookup"
import { botStatusService } from "@/services/bot-status"
import { pauseService } from "@/services/pause"
import { redisService } from "@/services/redis"

/** Each check settles on its own and never throws, so one outage costs one row, not the page. */
async function settle(name: string, run: () => Promise<string>): Promise<HealthCheck> {
  try {
    return { name, ok: true, detail: await run() }
  } catch (error) {
    return { name, ok: false, detail: error instanceof Error ? error.message : "Unreachable" }
  }
}

async function timed<T>(run: () => Promise<T>): Promise<number> {
  const start = performance.now()
  await run()
  return Math.round(performance.now() - start)
}

/** What this process says about itself. Answering at all is what tells the console it runs. */
export async function botStatus(): Promise<BotStatus> {
  return { ...botStatusService.snapshot(), paused: await pauseService.state() }
}

/** The bot itself, Postgres, Redis and Slack's `auth.test`, read at once. */
export async function healthChecks(): Promise<HealthCheck[]> {
  return Promise.all([
    settle("Bot", async () => `Running ${config.app.version}`),
    settle("Postgres", async () => `Answered in ${await timed(() => prismaClient.$queryRaw`SELECT 1`)} ms`),
    settle("Redis", async () => `Answered in ${await timed(() => redisService.getClient().ping())} ms`),
    settle("Slack API", async () => {
      const res = await fetch("https://slack.com/api/auth.test", {
        method: "POST",
        headers: { authorization: `Bearer ${config.slack.botToken}` },
      })
      const body = (await res.json()) as { ok?: boolean; error?: string; team?: string; user?: string }
      if (!body.ok) throw new Error(`auth.test said ${body.error ?? "no"}`)
      return `Signed in as @${body.user} in ${body.team}`
    }),
  ])
}

export async function lastWebhooks(providers: string[]): Promise<WebhookSeen[]> {
  if (providers.length === 0) return []
  const keys = providers.flatMap((p) => [lastWebhookKey(p, "accepted"), lastWebhookKey(p, "rejected")])
  const values = await redisService.getClient().mget(...keys)
  const at = (i: number) => (values[i] ? Number(values[i]) : null)
  return providers.map((provider, i) => ({ provider, acceptedAt: at(i * 2), rejectedAt: at(i * 2 + 1) }))
}

export async function readStaleCheck(): Promise<StaleCheck | null> {
  const raw = await redisService.getClient().get(STALE_CHECK_KEY)
  if (!raw) return null
  try {
    return JSON.parse(raw) as StaleCheck
  } catch {
    return null
  }
}

/** `GET /admin/health`: the checks, the queues and what failed in them, and when each host last called. */
export async function healthReport(): Promise<Health> {
  const bot = await botStatus()
  const [checks, queues] = await Promise.all([healthChecks(), queueCounts().catch(() => null)])
  const [webhooks, failed, failedPosts] = await Promise.all([
    lastWebhooks(bot.providers.map((p) => p.kind)).catch(() => null),
    queues ? failedJobs(queues).catch(() => []) : Promise.resolve([]),
    prismaClient.messageDelivery.count({ where: { deliveryStatus: "FAILED" } }),
  ])

  const channelIds = [...(queues ?? []).map((q) => q.channelId), ...failed.map((f) => f.channelId)]
  const { names } = await resolveChannelNames(channelIds.filter((id): id is string => Boolean(id)))
  const channel = (id: string | null): ChannelRef | null => (id ? { id, name: names.get(id) ?? null } : null)

  return {
    checks,
    bot,
    queues: queues?.map(({ channelId, ...q }) => ({ ...q, channel: channel(channelId) })) ?? null,
    failedJobs: failed.map(({ channelId, ...job }) => ({ ...job, channel: channel(channelId) })),
    failedPosts,
    webhooks,
  }
}

import type { Setup } from "@mitten/wire"

import { prismaClient } from "@/database/prisma"
import { fetchScopeReport } from "@/services/admin/slack-scopes"
import { botStatus, lastWebhooks } from "@/services/admin/status"

/** `GET /admin/setup`: what the Setup page checks off — scopes, webhooks arriving, a first tracking. */
export async function setup(): Promise<Setup> {
  const bot = await botStatus()
  const [scopes, tracked, webhooks] = await Promise.all([
    fetchScopeReport(),
    prismaClient.pRTracking.count(),
    lastWebhooks(bot.providers.map((p) => p.kind)).catch(() => []),
  ])
  return { bot, scopes, tracked, webhooks }
}

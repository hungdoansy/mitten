import type { ActionResult, StaleCheck } from "@mitten/wire"
import type Queue from "bull"

import { STALE_CHECK_KEY } from "@/constants/admin"

import { prismaClient } from "@/database/prisma"
import { adapterFor } from "@/providers/registry"
import { providerKind, providerName, refFromColumns, refKey } from "@/providers/types"
import { unlink } from "@/services/linking"
import { redisService } from "@/services/redis"
import { untrack } from "@/services/slack/untrack"
import { logger } from "@/utils/logger"

/** What the console can ask the bot to do. Each is checked and audited by `POST /admin/*` first. */
export type AdminAction =
  | { type: "stop_tracking"; trackingIds: number[]; actorSlackUserId: string }
  | { type: "unlink_account"; linkId: number }
  | { type: "retry_job"; queue: string; jobId: string }
  | { type: "retry_failed"; queue: string }
  | { type: "check_stale" }

export interface AdminDeps {
  /** A queue this process runs, by its Bull name; null for a name it does not own. */
  queueByName: (name: string) => Queue.Queue | null
}

/** How many PRs `check_stale` asks a host about at once. */
const STALE_CHECK_CONCURRENCY = 4

/**
 * Carry out one admin action from the console and say how it went. Never throws: the console
 * shows this answer, so every failure is an answer too.
 */
export async function runAdminAction(action: AdminAction, deps: AdminDeps): Promise<ActionResult> {
  try {
    switch (action.type) {
      case "stop_tracking":
        return await stopTracking(action.trackingIds, action.actorSlackUserId)
      case "unlink_account":
        return await unlinkAccount(action.linkId)
      case "retry_job":
        return await retryJob(deps, action.queue, action.jobId)
      case "retry_failed":
        return await retryFailed(deps, action.queue)
      case "check_stale":
        return await checkStale()
    }
  } catch (error) {
    logger.error("Admin action failed", { error, action: action.type })
    return { ok: false, message: error instanceof Error ? error.message : "The bot could not carry this out." }
  }
}

async function stopTracking(trackingIds: number[], actorSlackUserId: string): Promise<ActionResult> {
  const stopped = await untrack({ trackingIds }, { slackUserId: actorSlackUserId, source: "console" })
  if (stopped === 0) return { ok: true, message: "Nothing to stop: already stopped." }
  return {
    ok: true,
    message: `Stopped ${stopped} tracking${stopped === 1 ? "" : "s"}; the thread gets a confirmation shortly.`,
  }
}

async function unlinkAccount(linkId: number): Promise<ActionResult> {
  const link = await prismaClient.accountLink.findUnique({ where: { id: linkId } })
  if (!link) return { ok: true, message: "Already unlinked." }

  const kind = providerKind(link.provider)
  if (!adapterFor(kind)) {
    return { ok: false, message: `${providerName(kind)} is not enabled on this bot, so it cannot unlink the account.` }
  }

  const result = await unlink(kind, link.slackUserId)
  if (result === "failed")
    return { ok: false, message: `Could not unlink ${link.username}. The bot log has the error.` }
  return { ok: true, message: `Unlinked ${link.username} (${providerName(kind)}).` }
}

async function retryJob(deps: AdminDeps, queueName: string, jobId: string): Promise<ActionResult> {
  const queue = deps.queueByName(queueName)
  if (!queue) return { ok: false, message: `No queue named ${queueName}.` }

  const job = await queue.getJob(jobId)
  if (!job) return { ok: false, message: "That job is gone: cleaned up, or already retried and finished." }
  if ((await job.getState()) !== "failed") return { ok: true, message: "That job is no longer failed." }

  await job.retry()
  return { ok: true, message: "Queued for another attempt." }
}

async function retryFailed(deps: AdminDeps, queueName: string): Promise<ActionResult> {
  const queue = deps.queueByName(queueName)
  if (!queue) return { ok: false, message: `No queue named ${queueName}.` }

  const failed = await queue.getFailed()
  for (const job of failed) await job.retry()
  return {
    ok: true,
    message: failed.length ? `Queued ${failed.length} failed jobs again.` : "No failed jobs to retry.",
  }
}

/**
 * Ask each host whether the PRs still tracked are still open. One question per PR, however many
 * threads track it. The result goes to Redis, where the Pull requests page's stale filter reads it.
 */
async function checkStale(): Promise<ActionResult> {
  const trackings = await prismaClient.pRTracking.findMany({ where: { trackingStatus: "TRACKING" } })

  const byPr = new Map<string, typeof trackings>()
  for (const tracking of trackings) {
    const key = refKey(refFromColumns(tracking))
    byPr.set(key, [...(byPr.get(key) ?? []), tracking])
  }

  const result: StaleCheck = { checkedAt: 0, checked: byPr.size, stale: [], unreachable: 0 }
  const groups = [...byPr.values()]

  const worker = async () => {
    for (let group = groups.shift(); group; group = groups.shift()) {
      const ref = refFromColumns(group[0]!)
      const adapter = adapterFor(ref.kind)
      try {
        const pr = adapter && adapter.host === ref.host ? await adapter.getPr(ref) : null
        if (!pr) {
          result.unreachable++
          continue
        }
        if (pr.state === "open") continue
        for (const tracking of group) result.stale.push({ trackingId: tracking.id, state: pr.state })
      } catch (error) {
        logger.warn("Could not check a tracked PR", { error, prUrl: ref.url })
        result.unreachable++
      }
    }
  }
  await Promise.all(Array.from({ length: STALE_CHECK_CONCURRENCY }, worker))

  result.checkedAt = Date.now()
  await redisService.setJSON(STALE_CHECK_KEY, result)

  const stale = result.stale.length
  const checked = `Checked ${result.checked} PR${result.checked === 1 ? "" : "s"}`
  const found = stale
    ? `${stale} tracking${stale === 1 ? " is" : "s are"} on a merged or closed PR`
    : "every one is still open"
  const unreachable = result.unreachable ? ` ${result.unreachable} could not be checked.` : ""
  return { ok: true, message: `${checked}: ${found}.${unreachable}` }
}

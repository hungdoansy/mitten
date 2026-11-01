"use server"

import { refresh } from "next/cache"

import type { ActionResult } from "@mitten/wire"

import { requireAdminAction } from "@/lib/auth/guards"
import type { SessionPayload } from "@/lib/auth/session"
import { botAction } from "@/lib/bot-api"

/**
 * Every admin action the console offers. Each one checks the session, hands the work to the bot's
 * `/admin` API in the signed-in admin's name, and refreshes the page. The bot validates again,
 * carries it out with the same functions Slack's commands use, and writes the audit entry.
 *
 * Arguments arrive from the browser, bound or not: a server action is a public endpoint whatever
 * the button that calls it looks like. Only their shape is checked here, so a path is never built
 * from something that is not an id or a queue name.
 */

const isId = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0
const isQueueName = (value: unknown): value is string => typeof value === "string" && /^[a-z0-9-]+$/i.test(value)
const isJobId = (value: unknown): value is string => typeof value === "string" && /^[\w:.-]+$/.test(value)

async function act(run: (session: SessionPayload) => Promise<ActionResult> | ActionResult): Promise<ActionResult> {
  const auth = await requireAdminAction()
  if (!auth.ok) return { ok: false, message: auth.error }
  const result = await run(auth.session)
  refresh()
  return result
}

export async function stopTrackings(trackingIds: number[]): Promise<ActionResult> {
  return act((session) =>
    Array.isArray(trackingIds) && trackingIds.length > 0 && trackingIds.every(isId)
      ? botAction(session, "/trackings/stop", { ids: trackingIds })
      : { ok: false, message: "Nothing to stop." }
  )
}

export async function unlinkAccount(linkId: number): Promise<ActionResult> {
  return act((session) =>
    isId(linkId) ? botAction(session, `/accounts/${linkId}/unlink`) : { ok: false, message: "No such account." }
  )
}

export async function retryJob(queue: string, jobId: string): Promise<ActionResult> {
  return act((session) =>
    isQueueName(queue) && isJobId(jobId)
      ? botAction(session, `/queues/${queue}/jobs/${encodeURIComponent(jobId)}/retry`)
      : { ok: false, message: "No such job." }
  )
}

export async function retryFailed(queue: string): Promise<ActionResult> {
  return act((session) =>
    isQueueName(queue) ? botAction(session, `/queues/${queue}/retry`) : { ok: false, message: "No such queue." }
  )
}

/** Asks every host about every tracked PR, so it gets longer to answer than the others. */
export async function checkStale(): Promise<ActionResult> {
  return act((session) => botAction(session, "/trackings/check-stale", undefined, 60_000))
}

export async function pauseBot(): Promise<ActionResult> {
  return act((session) => botAction(session, "/pause"))
}

export async function resumeBot(): Promise<ActionResult> {
  return act((session) => botAction(session, "/resume"))
}

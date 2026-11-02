import {
  type ActionResult,
  AUDIT_ACTIONS,
  type AuditAction,
  type QueryValue,
  type SidebarStatus,
  parseChannelFilter,
  parseChannelStatusFilter,
  parseFlag,
  parseOnOffFilter,
  parsePage,
  parsePageSize,
  parsePrQuery,
  parseProviderFilter,
  parseQuery,
  parseSlackUserId,
  parseStatusFilter,
  parseUserKindFilter,
} from "@mitten/wire"
import express from "express"

import { actorOf, requireConsoleAdmin } from "@/http/admin/auth"
import {
  accessCounts,
  listChannels,
  listUsers,
  parseSettingValues,
  saveSettings,
  setChannel,
  setUserTracking,
  settingsView,
  userDetail,
} from "@/services/admin/access"
import { listAccounts } from "@/services/admin/accounts"
import { type AdminAction, runAdminAction } from "@/services/admin/actions"
import { listAudit, recordAudit } from "@/services/admin/audit"
import { overview } from "@/services/admin/overview"
import { queueCounts } from "@/services/admin/queues"
import { setup } from "@/services/admin/setup"
import { healthReport } from "@/services/admin/status"
import { MAX_STOP_BATCH, listTrackings, trackingDetail } from "@/services/admin/trackings"
import { usage } from "@/services/admin/usage"
import { pauseService } from "@/services/pause"
import { queueService } from "@/services/queue"
import { logger } from "@/utils/logger"

/**
 * `/admin/*`: the console's only way to read or change anything. Every route sits behind
 * `requireConsoleAdmin`; the shapes it answers with are `@mitten/wire`'s.
 *
 * Mounted before the global body parsers like every other route, so it parses its own JSON.
 */
export function adminRouter(): express.Router {
  const router = express.Router()
  router.use(requireConsoleAdmin())
  router.use(express.json({ limit: "100kb" }))

  router.get(
    "/status",
    handle(async (): Promise<SidebarStatus> => {
      const [paused, queues, counts] = await Promise.all([
        pauseService.state(),
        queueCounts().catch(() => null),
        accessCounts().catch(() => ({ waitingChannels: 0, refusedPeople: 0 })),
      ])
      return { paused, failedJobs: queues ? queues.reduce((sum, q) => sum + q.failed, 0) : null, ...counts }
    })
  )
  router.get(
    "/overview",
    handle(() => overview())
  )
  router.get(
    "/health",
    handle(() => healthReport())
  )
  router.get(
    "/setup",
    handle(() => setup())
  )
  router.get(
    "/usage",
    handle(() => usage())
  )

  router.get(
    "/trackings",
    handle(({ query: q }) =>
      listTrackings({
        query: parsePrQuery(queryValue(q.q)),
        provider: parseProviderFilter(queryValue(q.provider)),
        channel: parseChannelFilter(queryValue(q.channel)),
        status: parseStatusFilter(queryValue(q.status)),
        quiet: parseFlag(queryValue(q.quiet)),
        stale: parseFlag(queryValue(q.stale)),
        startedBy: parseSlackUserId(queryValue(q.startedBy)),
        ...paging(q),
      })
    )
  )
  router.get(
    "/trackings/:id",
    handle(async (req) => {
      const tracking = await trackingDetail(idParam(req.params.id))
      if (!tracking) throw new HttpError(404, "No such tracking")
      return tracking
    })
  )

  router.get(
    "/accounts",
    handle(({ query: q }) =>
      listAccounts({
        query: parseQuery(queryValue(q.q)),
        provider: parseProviderFilter(queryValue(q.provider)),
        ...paging(q),
      })
    )
  )

  router.get(
    "/settings",
    handle(() => settingsView())
  )
  router.get(
    "/channels",
    handle(({ query: q }) =>
      listChannels({
        status: parseChannelStatusFilter(queryValue(q.status)),
        shared: parseFlag(queryValue(q.shared)),
        query: parseQuery(queryValue(q.q)),
        ...paging(q),
      })
    )
  )
  router.get(
    "/users",
    handle(({ query: q }) =>
      listUsers({
        kind: parseUserKindFilter(queryValue(q.kind)),
        tracking: parseOnOffFilter(queryValue(q.tracking)),
        refused: parseFlag(queryValue(q.refused)),
        query: parseQuery(queryValue(q.q)),
        ...paging(q),
      })
    )
  )
  router.get(
    "/users/:id",
    handle(async (req) => {
      const { page, size } = paging(req.query)
      const detail = await userDetail(slackUserParam(req.params.id), page, size)
      if (!detail) throw new HttpError(404, "No such person")
      return detail
    })
  )

  router.get(
    "/audit",
    handle(({ query: q }) => {
      const action = queryValue(q.action)
      const actor = queryValue(q.actor)
      const outcome = queryValue(q.outcome)
      return listAudit({
        action: typeof action === "string" && Object.hasOwn(AUDIT_ACTIONS, action) ? (action as AuditAction) : null,
        actor: typeof actor === "string" && actor.trim() ? actor.trim() : null,
        outcome: outcome === "ok" || outcome === "failed" ? outcome : null,
        ...paging(q),
      })
    })
  )

  // Writes. Each is checked here, carried out by `runAdminAction` (the same functions Slack's
  // commands and shortcuts call), and written to the audit log with the actor from the token.
  router.post(
    "/trackings/stop",
    handle((req, res) => {
      const ids: unknown = req.body?.ids
      if (!Array.isArray(ids) || ids.length === 0 || !ids.every(isId)) throw new HttpError(400, "Nothing to stop.")
      if (ids.length > MAX_STOP_BATCH) throw new HttpError(400, `Stop at most ${MAX_STOP_BATCH} at once.`)
      return act(
        res,
        { type: "stop_tracking", trackingIds: ids, actorSlackUserId: actorOf(res).slackUserId },
        `tracking ${ids.slice(0, 20).join(", ")}`
      )
    })
  )
  router.post(
    "/trackings/check-stale",
    handle((_req, res) => act(res, { type: "check_stale" }, "all tracking PRs"))
  )
  router.post(
    "/accounts/:id/unlink",
    handle((req, res) => {
      const linkId = idParam(req.params.id)
      return act(res, { type: "unlink_account", linkId }, `account link ${linkId}`)
    })
  )
  router.post(
    "/queues/:queue/retry",
    handle((req, res) => {
      const queue = queueParam(req.params.queue)
      return act(res, { type: "retry_failed", queue }, queue)
    })
  )
  router.post(
    "/queues/:queue/jobs/:jobId/retry",
    handle((req, res) => {
      const queue = queueParam(req.params.queue)
      const jobId = req.params.jobId ?? ""
      if (!/^[\w:.-]+$/.test(jobId)) throw new HttpError(404, "No such job.")
      return act(res, { type: "retry_job", queue, jobId }, `${queue} job ${jobId}`)
    })
  )

  // Access writes audit themselves: a settings save writes one entry per changed setting.
  router.post(
    "/settings",
    handle((req, res) => {
      const values = parseSettingValues(req.body?.values)
      const version: unknown = req.body?.version
      if (!values || !Number.isSafeInteger(version) || (version as number) < 0) {
        throw new HttpError(400, "Send every setting as on or off, with the version you loaded.")
      }
      return saveSettings(values, version as number, actorOf(res))
    })
  )
  router.post(
    "/channels/:id",
    handle(async (req, res) => {
      const channelId = parseChannelFilter(req.params.id)
      const enabled: unknown = req.body?.enabled
      if (!channelId) throw new HttpError(404, "No such channel.")
      if (typeof enabled !== "boolean") throw new HttpError(400, "Say whether to turn mitten on or off.")
      const result = await setChannel(channelId, enabled, actorOf(res))
      if (!result) throw new HttpError(404, "mitten has never been in that channel.")
      return result
    })
  )
  router.post(
    "/users/:id/tracking",
    handle(async (req, res) => {
      const mayTrack: unknown = req.body?.mayTrack
      if (mayTrack !== null && typeof mayTrack !== "boolean") {
        throw new HttpError(400, "Say whether they can track, or null for the default.")
      }
      const result = await setUserTracking(slackUserParam(req.params.id), mayTrack, actorOf(res))
      if (!result) throw new HttpError(404, "That person has never used mitten.")
      return result
    })
  )

  router.post(
    "/pause",
    handle(async (_req, res) => {
      const actor = actorOf(res)
      await pauseService.pause(actor)
      const result = { ok: true, message: "Paused. mitten drops webhooks and ignores Slack until it is resumed." }
      await recordAudit(actor, { action: "pause", target: "the bot", ...result })
      return result
    })
  )
  router.post(
    "/resume",
    handle(async (_req, res) => {
      const actor = actorOf(res)
      await pauseService.resume(actor)
      const result = {
        ok: true,
        message: "Resumed. The next event posts as usual; nothing missed while paused is replayed.",
      }
      await recordAudit(actor, { action: "resume", target: "the bot", ...result })
      return result
    })
  )

  router.use((_req, res) => {
    res.status(404).json({ error: "Not found" })
  })
  return router
}

/** Run one admin action and record it, in the name of the admin the token names. */
async function act(res: express.Response, action: AdminAction, target: string): Promise<ActionResult> {
  const result = await runAdminAction(action, { queueByName: (name) => queueService.queueByName(name) })
  await recordAudit(actorOf(res), { action: action.type, target, ...result })
  return result
}

const isId = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0

function slackUserParam(raw: string | undefined): string {
  const id = parseSlackUserId(raw)
  if (!id) throw new HttpError(404, "No such person")
  return id
}

function queueParam(raw: string | undefined): string {
  if (!raw || !/^[a-z0-9-]+$/i.test(raw)) throw new HttpError(404, "No such queue.")
  return raw
}

/** A refusal a handler can throw with the status it should answer. */
export class HttpError extends Error {
  constructor(
    readonly httpStatus: number,
    message: string
  ) {
    super(message)
  }
}

/**
 * Answers with what `run` resolves to. Express 4 does not catch a rejected promise, so this
 * does: an `HttpError` keeps its status, anything else is logged and answered 500 without its
 * message, which may carry a query or a stack.
 */
export function handle<T>(run: (req: express.Request, res: express.Response) => Promise<T>): express.RequestHandler {
  return (req, res) => {
    // Through a promise, so a check that throws before its first await is answered the same way.
    Promise.resolve()
      .then(() => run(req, res))
      .then((body) => {
        if (!res.headersSent) res.json(body)
      })
      .catch((error: unknown) => {
        if (error instanceof HttpError) {
          res.status(error.httpStatus).json({ error: error.message })
          return
        }
        logger.error("Admin API request failed", { error, path: req.path, method: req.method })
        res.status(500).json({ error: "The bot could not answer this. Its log has the error." })
      })
  }
}

/** One query parameter, as the shared parsers take it. Anything nested (`?a[b]=c`) reads as absent. */
export function queryValue(value: unknown): QueryValue {
  if (typeof value === "string") return value
  if (Array.isArray(value) && value.every((v) => typeof v === "string")) return value as string[]
  return undefined
}

function paging(q: express.Request["query"]): { page: number; size: number } {
  return { page: parsePage(queryValue(q.page)), size: parsePageSize(queryValue(q.size)) }
}

/** A positive integer path id, or a 404: a malformed id names nothing. */
export function idParam(raw: string | undefined): number {
  const id = Number(raw)
  if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(404, "Not found")
  return id
}

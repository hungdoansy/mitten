import type express from "express"

import { lastWebhookKey } from "@/constants/admin"
import { adapterFor } from "@/providers/registry"
import type { ProviderKind, RawRequest } from "@/providers/types"
import { pauseService } from "@/services/pause"
import { queueService } from "@/services/queue"
import { redisService } from "@/services/redis"
import { logger } from "@/utils/logger"

/**
 * Express exposes a repeated header as an array. No provider sends its signature or token
 * twice, so an array becomes "absent" — and a missing signature fails verification.
 */
export function toRawHeaders(headers: express.Request["headers"]): RawRequest["headers"] {
  return Object.fromEntries(
    Object.entries(headers).map(([name, value]) => [name, typeof value === "string" ? value : undefined])
  )
}

/**
 * `POST /webhooks/{provider}`: verify, enqueue, answer. Parsing happens in the worker, so this
 * stays fast for the provider's delivery timeout and knows nothing about payload shapes.
 */
export function handleProviderWebhook(kind: ProviderKind) {
  return async (req: express.Request, res: express.Response): Promise<void> => {
    try {
      const adapter = adapterFor(kind)
      if (!adapter) {
        res.status(404).json({ error: `${kind} is not enabled` })
        return
      }

      // Not a Buffer means the raw parser skipped it (wrong content type): treat it as unsigned,
      // never hand it to the HMAC, which would throw and surface as a 500 instead of a 401.
      if (!Buffer.isBuffer(req.body)) {
        logger.warn("Webhook body was not raw; rejecting as unsigned", { provider: kind })
        res.status(401).json({ error: "Invalid signature" })
        return
      }

      const raw: RawRequest = { headers: toRawHeaders(req.headers), rawBody: req.body }
      if (!adapter.verifyWebhook(raw)) {
        logger.warn("Webhook verification failed", { provider: kind })
        await noteWebhook(kind, "rejected")
        res.status(401).json({ error: "Invalid signature" })
        return
      }

      // Paused: acknowledged so the host keeps the hook enabled, and dropped rather than held.
      if (await pauseService.isPaused()) {
        logger.info("Webhook dropped: paused", { provider: kind })
        await noteWebhook(kind, "accepted")
        res.status(200).json({ received: true, paused: true })
        return
      }

      // Only what the parser needs goes into the job: the full set would store the webhook
      // secret itself (GitLab sends it as a header) in Redis for every retained job.
      const parseHeaders = Object.fromEntries(adapter.parseHeaders.map((name) => [name, raw.headers[name]]))
      await queueService.addWebhookJob(kind, { headers: parseHeaders, rawBody: raw.rawBody })
      await noteWebhook(kind, "accepted")
      res.status(200).json({ received: true })
    } catch (error) {
      logger.error("Error handling webhook", { error, provider: kind })
      res.status(500).json({ error: "Internal server error" })
    }
  }
}

/**
 * When this provider's webhook last arrived, for the console's health page. A rejected one
 * usually means the webhook secret on the host no longer matches. `set` swallows its own
 * Redis errors, so this never fails the delivery.
 */
async function noteWebhook(kind: ProviderKind, outcome: "accepted" | "rejected"): Promise<void> {
  await redisService.set(lastWebhookKey(kind, outcome), String(Date.now()))
}

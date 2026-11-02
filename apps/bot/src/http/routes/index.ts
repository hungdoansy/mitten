import express from "express"

import { adminRouter } from "@/http/admin"
import { requireBodyUnder } from "@/http/body-limit"
import {
  handleDatabaseHealthCheck,
  handleHealthCheck,
  handleQueueStats,
  handleRedisHealthCheck,
} from "@/http/routes/health"
import { handleLinkConfirm, handleOAuthCallback } from "@/http/routes/oauth"
import { handleProviderWebhook } from "@/http/routes/webhooks"
import { slackService } from "@/services/slack"
import { logger } from "@/utils/logger"

const SLACK_BODY_LIMIT_BYTES = 1024 * 1024

/**
 * Mounts every route on `app`. Called BEFORE the global body parsers so Slack
 * Bolt's receiver and the raw-body provider webhooks see the unparsed body.
 */
export function registerRoutes(app: express.Application): void {
  // IMPORTANT: Slack events endpoint MUST be registered FIRST to avoid middleware conflicts
  // Add logging middleware specifically for Slack endpoints
  app.use("/slack", (req, _res, next) => {
    logger.info("Slack endpoint hit", {
      method: req.method,
      path: `/slack${req.path}`,
      headers: {
        "content-type": req.headers["content-type"],
        "x-slack-signature": req.headers["x-slack-signature"] ? "present" : "missing",
        "x-slack-request-timestamp": req.headers["x-slack-request-timestamp"],
      },
    })
    next()
  })

  // Slack events endpoint (handled by Slack Bolt) - BEFORE other middleware. Bolt reads the body
  // with no size limit before it checks the signature; Slack's own payloads are far under 1 MB.
  app.use("/slack", requireBodyUnder(SLACK_BODY_LIMIT_BYTES))
  app.use(slackService.getReceiver().router)

  // Provider webhooks need the raw body for signature checks, so they mount BEFORE JSON middleware.
  // express.raw's 100 KB default would reject a comment on a PR with a long description, or an MR
  // hook carrying a large one (GitLab allows a million characters), as a 413. mitten subscribes to
  // no push or release events, the payloads that approach GitHub's 25 MB cap, so 5 MB covers the
  // rest while bounding what an unsigned request can make the bot buffer.
  const rawJson = express.raw({ type: "application/json", limit: "5mb" })
  app.post("/webhooks/github", rawJson, handleProviderWebhook("github"))
  app.post("/webhooks/gitlab", rawJson, handleProviderWebhook("gitlab"))

  app.get("/health", handleHealthCheck)
  app.get("/health/database", handleDatabaseHealthCheck)
  app.get("/health/redis", handleRedisHealthCheck)
  app.get("/health/queues", handleQueueStats)

  // Account-linking OAuth callbacks: /auth/github/callback, /auth/gitlab/callback, then the
  // confirm page's form post.
  app.get("/auth/:provider/callback", handleOAuthCallback)
  app.post("/auth/:provider/confirm", express.urlencoded({ extended: false, limit: "2kb" }), handleLinkConfirm)

  // The admin console's API. 404 everywhere unless CONSOLE_API_SECRET is set.
  app.use("/admin", adminRouter())
}

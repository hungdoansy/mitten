import { REPLY_EMOJI } from "@/constants"
import type express from "express"
import { adapterFor } from "@/providers/registry"
import { parseProvider, providerName } from "@/providers/types"
import { beginLink, cancelLink, confirmLink, consumeOAuthState } from "@/services/linking"
import type * as SlackModule from "@/services/slack"
import { logger } from "@/utils/logger"
import { renderLinkConfirmPage, renderOAuthResultPage } from "@/utils/oauth-result-page"

/**
 * Headers for both linking pages: never framed (the confirm button must not be clickjacked), never
 * cached, and the callback's `code` never leaves in a Referer.
 */
function pageHeaders(res: express.Response): void {
  res.set({
    "Content-Security-Policy":
      "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
    "X-Frame-Options": "DENY",
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
  })
}

function failurePage(res: express.Response, status: number, name: string, why: string): void {
  res.status(status).send(
    renderOAuthResultPage({
      title: "Connection Failed",
      ok: false,
      heading: `${REPLY_EMOJI.FAILED} Connection Failed`,
      lines: [why || `There was an error connecting your ${name} account.`, "Please try again from Slack."],
    })
  )
}

/**
 * `GET /auth/:provider/callback`: the host sends the user back here after they authorize.
 * The state must be a live nonce minted for this same provider. Nothing is stored yet: the page
 * asks the person to confirm the Slack user the link goes to (`beginLink` says why).
 */
export async function handleOAuthCallback(req: express.Request, res: express.Response): Promise<void> {
  const provider = parseProvider(req.params.provider)
  pageHeaders(res)
  try {
    if (!provider || !adapterFor(provider)?.oauth) {
      res.status(404).json({ error: "Linking is not configured for this provider" })
      return
    }

    const { code, state } = req.query
    if (typeof code !== "string" || typeof state !== "string" || !code || !state) {
      res.status(400).json({ error: "Missing code or state parameter" })
      return
    }

    // Rejects unknown, expired, replayed and cross-provider states.
    const slackUserId = await consumeOAuthState(state, provider)
    if (!slackUserId) {
      res.status(400).json({ error: "Invalid or expired OAuth state" })
      return
    }

    const name = providerName(provider)
    let pending
    try {
      pending = await beginLink(provider, code, slackUserId)
    } catch (error) {
      logger.error("Account linking failed", { error, provider, slackUserId })
      failurePage(res, 500, name, "")
      return
    }

    res.send(renderLinkConfirmPage({ providerName: name, ...pending }))
  } catch (error) {
    logger.error("Error in OAuth callback handler", { error, provider })
    res.status(500).json({ error: "Internal server error" })
  }
}

/** `POST /auth/:provider/confirm`: the confirm page's Connect or Cancel. */
export async function handleLinkConfirm(req: express.Request, res: express.Response): Promise<void> {
  const provider = parseProvider(req.params.provider)
  pageHeaders(res)
  try {
    if (!provider || !adapterFor(provider)?.oauth) {
      res.status(404).json({ error: "Linking is not configured for this provider" })
      return
    }
    const name = providerName(provider)
    const pendingId = typeof req.body?.pending === "string" ? req.body.pending : ""

    if (req.body?.decision !== "confirm") {
      await cancelLink(provider, pendingId)
      res.send(
        renderOAuthResultPage({
          title: "Connection Cancelled",
          ok: false,
          heading: "Not connected",
          lines: [`Your ${name} account was not linked.`, "You can close this window."],
        })
      )
      return
    }

    let linked
    try {
      linked = await confirmLink(provider, pendingId)
    } catch (error) {
      logger.error("Account linking failed", { error, provider })
      failurePage(res, 500, name, "")
      return
    }
    if (!linked) {
      failurePage(res, 400, name, "This link expired or was already used.")
      return
    }

    // Lazy: the Slack service loads the handler modules, which import the routes' services back.
    const { slackService } = require("@/services/slack") as typeof SlackModule
    await slackService.sendConnectionSuccessMessage(linked.slackUserId, provider, linked.username)

    res.send(
      renderOAuthResultPage({
        title: `${name} Connected`,
        ok: true,
        heading: `${REPLY_EMOJI.DONE} Success!`,
        lines: [`Your ${name} account is connected to Slack.`, "You can now close this window and return to Slack."],
      })
    )
  } catch (error) {
    logger.error("Error in link confirm handler", { error, provider })
    res.status(500).json({ error: "Internal server error" })
  }
}

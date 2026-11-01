import type express from "express"
import { adapterFor } from "@/providers/registry"
import { parseProvider, providerName } from "@/providers/types"
import { completeLink, consumeOAuthState } from "@/services/linking"
import type * as SlackModule from "@/services/slack"
import { logger } from "@/utils/logger"
import { renderOAuthResultPage } from "@/utils/oauth-result-page"

/**
 * `GET /auth/:provider/callback`: the host sends the user back here after they authorize.
 * The state must be a live nonce minted for this same provider; the link is then stored and
 * the user gets a DM plus a repainted home tab.
 */
export async function handleOAuthCallback(req: express.Request, res: express.Response): Promise<void> {
  const provider = parseProvider(req.params.provider)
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

    // Rejects unknown, expired, replayed and cross-provider states: CSRF account-linking.
    const slackUserId = await consumeOAuthState(state, provider)
    if (!slackUserId) {
      res.status(400).json({ error: "Invalid or expired OAuth state" })
      return
    }

    const name = providerName(provider)
    let username: string
    try {
      username = await completeLink(provider, code, slackUserId)
    } catch (error) {
      logger.error("Account linking failed", { error, provider, slackUserId })
      res.status(500).send(
        renderOAuthResultPage({
          title: "Connection Failed",
          ok: false,
          heading: "❌ Connection Failed",
          lines: [`There was an error connecting your ${name} account.`, "Please try again from Slack."],
        })
      )
      return
    }

    // Lazy: the Slack service loads the handler modules, which import the routes' services back.
    const { slackService } = require("@/services/slack") as typeof SlackModule
    await slackService.sendConnectionSuccessMessage(slackUserId, provider, username)

    res.send(
      renderOAuthResultPage({
        title: `${name} Connected`,
        ok: true,
        heading: "✅ Success!",
        lines: [`Your ${name} account is connected to Slack.`, "You can now close this window and return to Slack."],
      })
    )
  } catch (error) {
    logger.error("Error in OAuth callback handler", { error, provider })
    res.status(500).json({ error: "Internal server error" })
  }
}

import type { App, BlockAction, ButtonAction } from "@slack/bolt"

import { ACTIONS, REPLY_EMOJI } from "@/constants"
import { parseProvider, providerName } from "@/providers/types"
import { startLink, unlink } from "@/services/linking"
import { publishHome } from "@/services/slack/home"
import { slackSender } from "@/services/slack/sender"
import { logger } from "@/utils/logger"

function section(text: string) {
  return { type: "section", text: { type: "mrkdwn", text } }
}

/** The provider a link/unlink button was rendered for (its `value`). */
function buttonProvider(body: BlockAction) {
  return parseProvider((body.actions[0] as ButtonAction | undefined)?.value)
}

export function registerAccountLinkHandlers(app: App): void {
  app.event("app_home_opened", async ({ event }) => {
    try {
      await publishHome(event.user)
    } catch (error) {
      logger.error("Error handling app_home_opened", { error, slackUserId: event.user })
    }
  })

  app.action<BlockAction>(ACTIONS.LINK_ACCOUNT, async ({ ack, body }) => {
    await ack()
    const provider = buttonProvider(body)
    const channelId = body.channel?.id
    try {
      const url = provider ? await startLink(provider, body.user.id) : null
      // Do not log the URL: its `state` is a single-use bearer nonce.
      logger.info("Link button clicked", { slackUserId: body.user.id, provider, configured: !!url })

      const lines = url
        ? [`<${url}|${REPLY_EMOJI.LINK} Connect your ${providerName(provider!)} account>`]
        : [`Linking isn't configured for ${provider ? providerName(provider) : "that provider"} here.`]

      if (body.view?.type === "home") {
        await slackSender.publishHome(body.user.id, { type: "home", blocks: lines.map(section) })
      } else if (channelId) {
        await slackSender.postEphemeral({ channel: channelId, user: body.user.id, text: lines.join("\n") })
      }
    } catch (error) {
      logger.error("Error handling link_account action", { error, slackUserId: body.user.id, provider })
    }
  })

  app.action<BlockAction>(ACTIONS.UNLINK_ACCOUNT, async ({ ack, body }) => {
    await ack()
    const provider = buttonProvider(body)
    // App Home has no channel; only a channel/DM click gets an ephemeral confirmation.
    const channelId = body.channel?.id
    if (!provider) return

    // The disconnect itself. A failure here — and only here — means it did not happen.
    const result = await unlink(provider, body.user.id)
    if (result === "failed") {
      if (channelId) {
        await slackSender.postEphemeral({
          channel: channelId,
          user: body.user.id,
          text: `${REPLY_EMOJI.FAILED} Failed to disconnect your ${providerName(provider)} account. Please try again.`,
        })
      }
      return
    }

    // Best-effort UI updates: the disconnect already happened, so these failing is not a failed disconnect.
    try {
      await publishHome(body.user.id)
    } catch (error) {
      logger.error("Failed to repaint App Home after unlink", { error, slackUserId: body.user.id, provider })
    }
    if (channelId) {
      try {
        await slackSender.postEphemeral({
          channel: channelId,
          user: body.user.id,
          text: `Your ${providerName(provider)} account is disconnected.`,
        })
      } catch (error) {
        logger.error("Failed to send the unlink confirmation", { error, channelId, slackUserId: body.user.id })
      }
    }
  })
}

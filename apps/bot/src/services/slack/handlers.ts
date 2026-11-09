import type { App } from "@slack/bolt"
import type { WebClient } from "@slack/web-api"

import { COMMANDS, REPLY_EMOJI } from "@/constants"
import { dispatch, parseInvocationText } from "@/services/slack/commands"
import { registerAccountLinkHandlers } from "@/services/slack/handlers/account-link"
import { registerChannelHandlers } from "@/services/slack/handlers/channels"
import { registerMentionHandlers } from "@/services/slack/handlers/mentions"
import { registerPrTrackingHandlers } from "@/services/slack/handlers/pr-tracking"
import { pauseGate } from "@/services/slack/pause-gate"
import { logger } from "@/utils/logger"

export function registerEventHandlers(
  app: App,
  _client: WebClient,
  isMittenBot: (botId: string) => Promise<boolean>
): void {
  // First, so a paused bot starts nothing however a request arrives.
  app.use(pauseGate)

  // Add general event logging
  app.event(/.+/, async ({ event }) => {
    logger.info("Slack event received", {
      type: event.type,
      user: "user" in event ? event.user : undefined,
      channel: "channel" in event ? event.channel : undefined,
      slackTs: "ts" in event ? event.ts : undefined,
    })
  })

  // Per-domain listener registration. Each module imports only the service
  // singletons its own domain needs, keeping this file's import surface small.
  registerPrTrackingHandlers(app, isMittenBot)
  registerAccountLinkHandlers(app)
  registerMentionHandlers(app)
  registerChannelHandlers(app)

  // `/mitten <verb>`. `@mitten <verb>` reaches the same dispatcher from
  // handlers/mentions.ts. `respond()` uses the response_url, so the reply works
  // even in a channel mitten has not joined.
  app.command(COMMANDS.MITTEN, async ({ ack, command, respond, client }) => {
    await ack()
    try {
      const reply = await dispatch(
        {
          source: "slash",
          slackUserId: command.user_id,
          channelId: command.channel_id,
          args: parseInvocationText(command.text || ""),
        },
        client
      )
      await respond({ response_type: "ephemeral", text: reply.text })
    } catch (error) {
      logger.error("Error handling /mitten command", { error, userId: command.user_id })
      try {
        await respond({ response_type: "ephemeral", text: `${REPLY_EMOJI.FAILED} Failed to process the command.` })
      } catch {
        // Avoid masking the original error
      }
    }
  })

  // Logs any button click no handler claims. Ids only: the body carries a response_url that can
  // post to the channel for 30 minutes, and the legacy verification token.
  app.action(/.+/, async ({ body, action }) => {
    logger.info("A button/action clicked", {
      userId: body.user.id,
      actionId: "action_id" in action ? action.action_id : undefined,
      channelId: body.channel?.id,
    })
  })
}

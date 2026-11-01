import type { App } from "@slack/bolt"

import { slackService } from "@/services/slack"
import { dispatch, parseInvocationText } from "@/services/slack/commands"
import { slackSender } from "@/services/slack/sender"
import { logger } from "@/utils/logger"

/**
 * `@mitten <verb>` runs the same dispatcher as `/mitten <verb>`. A bare or
 * unrecognized mention answers with help rather than silence — mentioning a
 * bot is the most natural way to ask what it does.
 *
 * The reply is ephemeral, so a misfired mention never litters the channel, and
 * stays in the thread when the mention came from one.
 */
export function registerMentionHandlers(app: App): void {
  app.event("app_mention", async ({ event, client: mentionClient }) => {
    try {
      const userId = event.user
      if (!userId) return

      const reply = await dispatch(
        {
          source: "mention",
          slackUserId: userId,
          channelId: event.channel,
          ...(event.thread_ts ? { threadTs: event.thread_ts } : {}),
          args: parseInvocationText(event.text || "", slackService.getBotUserId()),
        },
        mentionClient
      )

      await slackSender.postEphemeral({
        channel: event.channel,
        user: userId,
        ...(event.thread_ts ? { thread_ts: event.thread_ts } : {}),
        text: reply.text,
      })
    } catch (error) {
      logger.error("Error handling app_mention", {
        error,
        channelId: event.channel,
        userId: event.user,
      })
    }
  })
}

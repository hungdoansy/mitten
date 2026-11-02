import type { AnyMiddlewareArgs, Middleware } from "@slack/bolt"

import { CHANNEL_EVENTS, PAUSED_TEXT } from "@/constants"
import { pauseService } from "@/services/pause"
import { slackSender } from "@/services/slack/sender"
import { logger } from "@/utils/logger"

type Body = {
  type?: string
  command?: string
  event?: { type?: string }
  channel?: { id?: string }
  user?: { id?: string }
}

/**
 * Global Bolt middleware: while the console has the bot paused, nothing in Slack starts work.
 *
 * - Slash commands answer `PAUSED_TEXT` in the ack itself.
 * - Message shortcuts are acked and answered ephemerally in their channel.
 * - Events (pasted links, mentions, reactions, deletions) are dropped, except `app_home_opened`
 *   and `CHANNEL_EVENTS`: a channel joined or shared while paused must still be recorded, or it
 *   would start on when it should wait. Recording it says nothing in Slack while paused: the
 *   inviter's note and the admins' DMs are skipped (`services/channels.ts`, `services/approvals.ts`).
 * - App Home and its buttons keep working: they concern a person's own accounts, not a channel,
 *   and the home tab is where the paused banner shows.
 */
export const pauseGate: Middleware<AnyMiddlewareArgs> = async (args) => {
  if (!(await pauseService.isPaused())) return args.next()

  const body = args.body as Body
  if (body.type === "event_callback") {
    if (body.event?.type === "app_home_opened" || CHANNEL_EVENTS.has(body.event?.type ?? "")) return args.next()
    return
  }

  const ack = "ack" in args && typeof args.ack === "function" ? (args.ack as (reply?: unknown) => Promise<void>) : null
  if (body.command) {
    await ack?.({ response_type: "ephemeral", text: PAUSED_TEXT })
    return
  }
  if (body.type === "message_action" || body.type === "shortcut") {
    await ack?.()
    const channel = body.channel?.id
    const user = body.user?.id
    if (channel && user) {
      await slackSender.postEphemeral({ channel, user, text: PAUSED_TEXT }).catch((error: unknown) => {
        logger.warn("Could not say the bot is paused", { error, channelId: channel })
      })
    }
    return
  }
  return args.next()
}

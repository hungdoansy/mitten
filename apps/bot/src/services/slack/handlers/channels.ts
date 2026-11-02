import type { App } from "@slack/bolt"
import type { WebClient } from "@slack/web-api"

import { channelJoined, channelLeft, channelSharingChanged } from "@/services/channels"
import { slackService } from "@/services/slack"
import { logger } from "@/utils/logger"

/**
 * mitten joining, leaving, and channels becoming shared or unshared. A join or leave of anyone
 * but mitten itself is ignored: the event fires for every member of a channel mitten is in.
 */
export function registerChannelHandlers(app: App): void {
  app.event("member_joined_channel", async ({ event, client }) => {
    if (event.user !== slackService.getBotUserId()) return
    try {
      await channelJoined(client, event.channel, event.inviter || undefined)
    } catch (error) {
      logger.error("Could not record a channel mitten joined", { error, channelId: event.channel })
    }
  })

  app.event("member_left_channel", async ({ event }) => {
    if (event.user !== slackService.getBotUserId()) return
    try {
      await channelLeft(event.channel)
    } catch (error) {
      logger.error("Could not record a channel mitten left", { error, channelId: event.channel })
    }
  })

  app.event("channel_shared", async ({ event, client }) => {
    await sharingChanged(client, event.channel)
  })
  app.event("channel_unshared", async ({ event, client }) => {
    await sharingChanged(client, event.channel)
  })
}

async function sharingChanged(client: WebClient, channelId: string): Promise<void> {
  try {
    await channelSharingChanged(client, channelId)
  } catch (error) {
    logger.error("Could not record a channel's sharing", { error, channelId })
  }
}

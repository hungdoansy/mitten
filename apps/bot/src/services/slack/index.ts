import { App, ExpressReceiver } from "@slack/bolt"
import type { WebClient } from "@slack/web-api"

import { config } from "@/config"
import { logger } from "@/utils/logger"

import { ACTIONS, REPLY_EMOJI } from "@/constants"
import { type ProviderKind, providerName } from "@/providers/types"
import { setWorkspaceTeamId } from "@/services/slack-users"
import { publishHome } from "@/services/slack/home"
import { SLACK_RETRY_CONFIG, slackSender } from "@/services/slack/sender"
import { noun } from "@/utils/formatters"
import { escapeMrkdwn } from "@/utils/slack"
import { registerEventHandlers } from "@/services/slack/handlers"

export class SlackService {
  private static instance: SlackService
  private app: App
  private client: WebClient
  private receiver: ExpressReceiver

  // Cache for mitten bot identification
  private mittenBotIds: Set<string> = new Set()
  private mittenAppId: string | null = null
  private mittenUserId: string | null = null
  private workspaceTeamId: string | null = null

  private constructor() {
    // Create Express receiver to integrate with existing Express app
    this.receiver = new ExpressReceiver({
      signingSecret: config.slack.signingSecret,
      endpoints: "/slack/events",
    })

    this.app = new App({
      token: config.slack.botToken,
      receiver: this.receiver,
      // The same fail-fast retries as the sender's client (services/slack/sender.ts), for the reads
      // handlers make through Bolt's per-request client.
      clientOptions: { retryConfig: SLACK_RETRY_CONFIG },
      logger: {
        debug: (msg) => logger.debug(msg),
        info: (msg) => logger.info(msg),
        warn: (msg) => logger.warn(msg),
        error: (msg) => logger.error(msg),
        setLevel: () => {},
        getLevel: () => "info" as any,
        setName: () => {},
      },
    })

    this.client = slackSender.getClient()

    registerEventHandlers(this.app, this.client, this.isMittenBot.bind(this))
  }

  public static getInstance(): SlackService {
    if (!SlackService.instance) {
      SlackService.instance = new SlackService()
    }

    return SlackService.instance
  }

  public getReceiver() {
    return this.receiver
  }

  public getClient() {
    return this.client
  }

  public getBotUserId(): string | null {
    return this.mittenUserId
  }

  /** The workspace mitten is installed in, from `auth.test`; null until `initialize` has run. */
  public getWorkspaceTeamId(): string | null {
    return this.workspaceTeamId
  }

  /**
   * Initialize mitten app identification (call this during app startup)
   */
  public async initialize(): Promise<void> {
    try {
      // Get our own bot info to determine the app_id
      const authResult = await this.client.auth.test()
      if (authResult.ok) {
        if (authResult.user_id) {
          this.mittenUserId = authResult.user_id
        }
        if (authResult.team_id) {
          this.workspaceTeamId = authResult.team_id
          setWorkspaceTeamId(authResult.team_id)
        }
        if (authResult.bot_id) {
          const botInfo = await this.client.bots.info({ bot: authResult.bot_id })
          if (botInfo.ok && botInfo.bot?.app_id) {
            this.mittenAppId = botInfo.bot.app_id
            this.mittenBotIds.add(authResult.bot_id)
          }
        }
        logger.info("Initialized mitten app identification", {
          appId: this.mittenAppId,
          botId: authResult.bot_id,
          userId: this.mittenUserId,
        })
      }
    } catch (error) {
      logger.error("Failed to initialize mitten app identification", { error })
    }
  }

  /**
   * Check if a bot_id belongs to mitten (with caching)
   */
  private async isMittenBot(botId: string): Promise<boolean> {
    // Already known to be mitten
    if (this.mittenBotIds.has(botId)) {
      return true
    }

    // If we don't have the app_id yet, we can't check
    if (!this.mittenAppId) {
      return false
    }

    try {
      const result = await this.client.bots.info({ bot: botId })
      if (result.ok && result.bot?.app_id === this.mittenAppId) {
        // Cache this bot_id for future checks
        this.mittenBotIds.add(botId)
        logger.info("Discovered new mitten bot_id", { botId, appId: this.mittenAppId })
        return true
      }
    } catch (error) {
      logger.debug("Failed to get bot info", { botId, error })
    }

    return false
  }

  /** DM a freshly linked user, then repaint their home tab. Best effort: the link already holds. */
  public async sendConnectionSuccessMessage(
    slackUserId: string,
    provider: ProviderKind,
    username: string
  ): Promise<void> {
    const name = providerName(provider)
    try {
      const dmChannelId = await slackSender.openDm(slackUserId)
      if (dmChannelId) {
        await slackSender.post({
          channel: dmChannelId,
          text: `Connected to ${name} as @${username}`,
          blocks: [
            {
              type: "section",
              text: {
                type: "mrkdwn",
                text: `${REPLY_EMOJI.DONE} *Connected to ${name}* as @${escapeMrkdwn(username)}\n\nmitten will now @-mention you when someone reviews or comments on your ${noun(provider)}s.`,
              },
            },
            {
              type: "actions",
              elements: [
                {
                  type: "button",
                  text: { type: "plain_text", text: "Disconnect" },
                  action_id: ACTIONS.UNLINK_ACCOUNT,
                  value: provider,
                  style: "danger",
                },
              ],
            },
          ],
          unfurl_links: false,
        })
      }
      await publishHome(slackUserId)
    } catch (error) {
      logger.error("Error sending connection success message", { error, slackUserId, provider })
    }
  }
}

export const slackService = SlackService.getInstance()

import {
  type ChatPostEphemeralArguments,
  type ChatPostMessageArguments,
  type ChatPostMessageResponse,
  type View,
  WebClient,
} from "@slack/web-api"

import { config } from "@/config"

/** Two retries on a failure other than a 429; Slack's `Retry-After` waits are honored separately. */
export const SLACK_RETRY_CONFIG = { retries: 2 }

/**
 * The one way mitten writes to Slack. Every post, ephemeral, delete, reaction, App Home publish
 * and DM goes through here (`__tests__/sender-fence.test.ts` fails CI otherwise), so retries and
 * the client's settings live in one place.
 *
 * Two paths call it. Replies to the person who asked (ephemerals, App Home, a DM) call it at
 * once: they are waiting, and Slack wants an answer within seconds. Posts into a channel or a
 * thread go through the outbox (`services/outbox`), whose per-channel queue paces and orders them
 * before calling `post` here.
 *
 * The client waits out Slack's 429 `Retry-After` itself, but gives up on anything else after two
 * retries: the SDK's default (ten retries over half an hour) would hold a queue worker that long,
 * and Bull's own retries already cover a job.
 */
export class SlackSender {
  private static instance: SlackSender
  private client: WebClient | null = null

  private constructor() {}

  public static getInstance(): SlackSender {
    if (!SlackSender.instance) {
      SlackSender.instance = new SlackSender()
    }
    return SlackSender.instance
  }

  /** The shared client, built on first use. Reads (`conversations.info`, `users.info`) use it too. */
  public getClient(): WebClient {
    if (!this.client) {
      this.client = new WebClient(config.slack.botToken, { retryConfig: SLACK_RETRY_CONFIG })
    }
    return this.client
  }

  public post(args: ChatPostMessageArguments): Promise<ChatPostMessageResponse> {
    return this.getClient().chat.postMessage(args)
  }

  public async postEphemeral(args: ChatPostEphemeralArguments): Promise<void> {
    await this.getClient().chat.postEphemeral(args)
  }

  public async delete(channel: string, ts: string): Promise<void> {
    await this.getClient().chat.delete({ channel, ts })
  }

  public async addReaction(channel: string, timestamp: string, name: string): Promise<void> {
    await this.getClient().reactions.add({ channel, timestamp, name })
  }

  public async removeReaction(channel: string, timestamp: string, name: string): Promise<void> {
    await this.getClient().reactions.remove({ channel, timestamp, name })
  }

  public async publishHome(userId: string, view: View): Promise<void> {
    await this.getClient().views.publish({ user_id: userId, view })
  }

  /** The DM channel with a person, or null when Slack would not open one. */
  public async openDm(userId: string): Promise<string | null> {
    const dm = await this.getClient().conversations.open({ users: userId })
    return dm.channel?.id ?? null
  }
}

export const slackSender = SlackSender.getInstance()

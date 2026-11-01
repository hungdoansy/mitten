import { prismaClient } from "@/database/prisma"
import { type ProviderKind, providerColumn } from "@/providers/types"
import type * as SlackModule from "@/services/slack"
import { logger } from "@/utils/logger"
import { escapeMrkdwn } from "@/utils/slack"

/** Who a post appears to come from: a linked user's Slack name and avatar, set on `chat.postMessage`. */
export interface SlackSender {
  username: string
  iconUrl?: string
}

/**
 * The Slack user id a provider account is linked to, else null. A lookup error answers null,
 * never throws: it must not stop the message.
 */
async function linkedSlackUserId(provider: ProviderKind, host: string, providerUserId: string): Promise<string | null> {
  if (!providerUserId) return null
  try {
    const link = await prismaClient.accountLink.findUnique({
      where: { provider_host_providerUserId: { provider: providerColumn(provider), host, providerUserId } },
      select: { slackUserId: true },
    })
    return link?.slackUserId ?? null
  } catch (error) {
    logger.warn("Could not resolve a Slack mention", { error, provider, providerUserId })
    return null
  }
}

/**
 * `<@U…>` for a provider user who linked that account, else null. Used directly for people who
 * did not act, such as a PR's author, where an unlinked name would only be noise.
 */
export async function resolveLinkedSlackMention(
  provider: ProviderKind,
  host: string,
  providerUserId: string
): Promise<string | null> {
  const slackUserId = await linkedSlackUserId(provider, host, providerUserId)
  return slackUserId ? `<@${slackUserId}>` : null
}

/**
 * The Slack mention for each username a comment @-mentions who linked that account, keyed by the
 * lowercased username (hosts compare usernames without case). Unlinked names are simply absent,
 * so they stay plain text. A lookup error answers an empty map: tags are a courtesy, never a
 * reason to hold the post.
 *
 * Matches the username saved at link time. Someone who renamed on the host since is found again
 * once they relink.
 */
export async function resolveMentionedUsers(
  provider: ProviderKind,
  host: string,
  usernames: readonly string[]
): Promise<Map<string, string>> {
  if (usernames.length === 0) return new Map()
  try {
    const links = await prismaClient.accountLink.findMany({
      where: { provider: providerColumn(provider), host, username: { in: [...usernames], mode: "insensitive" } },
      select: { username: true, slackUserId: true },
    })
    return new Map(links.map((link) => [link.username.toLowerCase(), `<@${link.slackUserId}>`]))
  } catch (error) {
    logger.warn("Could not resolve the users a comment mentions", { error, provider, mentionCount: usernames.length })
    return new Map()
  }
}

/** A Slack user's display name and avatar, or null when Slack cannot say. */
async function slackSenderOf(slackUserId: string): Promise<SlackSender | null> {
  try {
    // Lazy: the Slack service loads the handler modules, which reach back into services.
    const { slackService } = require("@/services/slack") as typeof SlackModule
    const { user } = await slackService.getClient().users.info({ user: slackUserId })
    const username = user?.profile?.display_name || user?.real_name || user?.name
    if (!username) return null
    return { username, iconUrl: user?.profile?.image_72 }
  } catch (error) {
    logger.warn("Could not read a linked user's Slack profile", { error, slackUserId })
    return null
  }
}

/**
 * How an actor from a git host appears in Slack. Linked: `<@U…>`, and their Slack name and avatar
 * to post under, so the post needs no name line. Unlinked: their host username as plain text —
 * never a Slack mention, since a matching Slack handle is not the same person.
 *
 * Fails soft: a lookup error falls back to the plain name, and a profile error to no sender, in
 * which case the post names the actor itself.
 */
export async function resolveActor(
  provider: ProviderKind,
  host: string,
  providerUserId: string,
  username: string
): Promise<{ mention: string; slackUserId?: string; sender?: SlackSender }> {
  const slackUserId = await linkedSlackUserId(provider, host, providerUserId)
  if (!slackUserId) return { mention: `@${escapeMrkdwn(username)}` }
  const sender = await slackSenderOf(slackUserId)
  return { mention: `<@${slackUserId}>`, slackUserId, ...(sender && { sender }) }
}

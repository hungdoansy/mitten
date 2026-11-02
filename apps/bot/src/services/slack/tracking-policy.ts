import type { WebClient } from "@slack/web-api"

import { logger } from "@/utils/logger"

/**
 * Who may start tracking, and where. mitten reads a PR with its own GitHub App or GitLab token, so
 * a tracked PR's title, comments and reviews reach everyone in the channel whether or not they can
 * open the repository. Full members of the workspace are trusted with that, as they are with
 * anything else posted there; guests and other organizations are not:
 *
 * - a guest (`is_restricted` or `is_ultra_restricted`) cannot start tracking anywhere;
 * - nobody can start tracking in a channel shared with another organization (Slack Connect).
 *
 * Fails closed: when Slack cannot say, nothing is tracked and the requester is asked to try again.
 */
export type TrackingRefusal = "guest" | "external_channel" | "unknown"

export const REFUSAL_TEXT: Record<TrackingRefusal, string> = {
  guest: "mitten does not track PRs for guest accounts. Ask a full member of the workspace to start tracking.",
  external_channel:
    "mitten does not track PRs in channels shared with other organizations: their members would see private PR activity.",
  unknown:
    "mitten could not check who may track PRs here. If mitten is not in this channel, invite it first; otherwise try again in a minute.",
}

/** Why `userId` may not start tracking in `channel`, or null when they may. */
export async function trackingRefusal(
  client: WebClient,
  channel: { is_ext_shared?: boolean; is_pending_ext_shared?: boolean } | undefined,
  userId: string | undefined
): Promise<TrackingRefusal | null> {
  if (!channel) return "unknown"
  if (channel.is_ext_shared || channel.is_pending_ext_shared) return "external_channel"
  if (!userId) return "unknown"
  try {
    const { user } = await client.users.info({ user: userId })
    if (!user) return "unknown"
    return user.is_restricted || user.is_ultra_restricted ? "guest" : null
  } catch (error) {
    logger.warn("Could not read the requester's Slack account", { error, slackUserId: userId })
    return "unknown"
  }
}

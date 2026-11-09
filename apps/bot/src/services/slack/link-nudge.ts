import { ACTIONS, REPLY_EMOJI } from "@/constants"
import { type ProviderKind, providerName } from "@/providers/types"
import { linkableProviders, linkedAccounts } from "@/services/linking"
import { redisService } from "@/services/redis"
import { slackSender } from "@/services/slack/sender"
import { noun } from "@/utils/formatters"
import { logger } from "@/utils/logger"

/**
 * Providers worth suggesting a link for: ones the message's PRs live on, that can link here,
 * and that the poster has not linked. Each once, in order of first appearance.
 */
export function providersToNudge(
  refKinds: ProviderKind[],
  linkable: ReadonlySet<ProviderKind>,
  linked: ReadonlySet<ProviderKind>
): ProviderKind[] {
  return [...new Set(refKinds)].filter((kind) => linkable.has(kind) && !linked.has(kind))
}

/**
 * Tracking never waits on a linked account. A poster without one gets a single ephemeral
 * suggestion per provider — ever: the Redis marker has no TTL, so a user who ignores it is not
 * asked again. A Redis failure skips the nudge rather than risk repeating it.
 */
export async function nudgeUnlinkedPoster(
  channel: string,
  slackUserId: string,
  refKinds: ProviderKind[]
): Promise<void> {
  try {
    const linkable = new Set(linkableProviders())
    if (!refKinds.some((kind) => linkable.has(kind))) return
    const linked = new Set((await linkedAccounts(slackUserId)).keys())

    for (const kind of providersToNudge(refKinds, linkable, linked)) {
      if (!(await redisService.setnx(`link_nudged:${kind}:${slackUserId}`, "1"))) continue
      const name = providerName(kind)
      const text = `${REPLY_EMOJI.LINK} Link your ${name} account so mitten @-mentions you when someone reviews or comments on your ${noun(kind)}s.`
      await slackSender.postEphemeral({
        channel,
        user: slackUserId,
        text,
        blocks: [
          { type: "section", text: { type: "mrkdwn", text } },
          {
            type: "actions",
            elements: [
              {
                type: "button",
                text: { type: "plain_text", text: `Link ${name}` },
                action_id: ACTIONS.LINK_ACCOUNT,
                value: kind,
                style: "primary",
              },
            ],
          },
        ],
      })
    }
  } catch (error) {
    logger.warn("Could not send the link nudge", { error, slackUserId, channelId: channel })
  }
}

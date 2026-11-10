import { REPLY_EMOJI } from "@/constants"
import { NOTICE_KIND, type PostNotice, type UntrackActor, type UntrackedPr } from "@/services/outbox/types"
import { ackLine } from "@/services/slack/tracking-ack"
import { type FormattedMessage, formatEvent, formatJoinNotice, nounFor, refLabel } from "@/utils/formatters"

/**
 * How each outbox notice looks in Slack. The only place a channel or thread post is built: the
 * producers queue neutral notices, and the outbox worker calls this just before sending.
 */
export function renderNotice(notice: PostNotice): FormattedMessage {
  switch (notice.kind) {
    case NOTICE_KIND.EVENT: {
      const { inBody, ...people } = notice.mentions
      return formatEvent(
        notice.event,
        { ...people, ...(inBody?.length && { inBody: new Map(inBody) }) },
        { sharedThread: notice.sharedThread }
      )
    }
    case NOTICE_KIND.JOINED:
      return formatJoinNotice(notice.mention)
    case NOTICE_KIND.TRACKED: {
      const prList = notice.lines.map(({ ref, title }) => ackLine(ref, title)).join("\n")
      return {
        text: "Now tracking",
        blocks: [{ type: "section", text: { type: "mrkdwn", text: `${REPLY_EMOJI.DONE} Now tracking:\n${prList}` } }],
      }
    }
    case NOTICE_KIND.UNTRACKED:
      return {
        text: `Stopped tracking ${nounFor(notice.prs.map((pr) => pr.kind))}`,
        blocks: confirmationBlocks(notice.prs, notice.actor),
      }
  }
}

/** The untrack confirmation: the PRs the thread no longer follows, and who stopped them. */
export function confirmationBlocks(prs: UntrackedPr[], actor: UntrackActor) {
  const prList = prs.map((pr) => `• <${pr.url}|${refLabel(pr)}>`).join("\n")
  const by = `Untracked by <@${actor.slackUserId}>${actor.source === "console" ? " from the admin console" : ""}`
  return [
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text: `${REPLY_EMOJI.STOPPED} Stopped tracking ${nounFor(prs.map((pr) => pr.kind))}:\n${prList}`,
      },
    },
    { type: "context", elements: [{ type: "mrkdwn", text: by }] },
  ]
}

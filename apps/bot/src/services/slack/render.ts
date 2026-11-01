import type { PostNotice, UntrackActor } from "@/services/outbox/types"
import { ackLine } from "@/services/slack/tracking-ack"
import { type FormattedMessage, formatEvent, formatJoinNotice } from "@/utils/formatters"

/**
 * How each outbox notice looks in Slack. The only place a channel or thread post is built: the
 * producers queue neutral notices, and the outbox worker calls this just before sending.
 */
export function renderNotice(notice: PostNotice): FormattedMessage {
  switch (notice.kind) {
    case "event": {
      const { inBody, ...people } = notice.mentions
      return formatEvent(
        notice.event,
        { ...people, ...(inBody?.length && { inBody: new Map(inBody) }) },
        { sharedThread: notice.sharedThread }
      )
    }
    case "joined":
      return formatJoinNotice(notice.mention)
    case "tracked": {
      const prList = notice.lines.map(({ ref, title }) => ackLine(ref, title)).join("\n")
      return {
        text: "Now tracking",
        blocks: [{ type: "section", text: { type: "mrkdwn", text: `✅ Now tracking:\n${prList}` } }],
      }
    }
    case "untracked":
      return { text: "Stopped tracking PRs", blocks: confirmationBlocks(notice.prs, notice.actor) }
  }
}

/** The untrack confirmation: the PRs the thread no longer follows, and who stopped them. */
export function confirmationBlocks(prs: { url: string; repoPath: string; number: number }[], actor: UntrackActor) {
  const prList = prs.map((pr) => `• <${pr.url}|${pr.repoPath}#${pr.number}>`).join("\n")
  const by = `Untracked by <@${actor.slackUserId}>${actor.source === "console" ? " from the admin console" : ""}`
  return [
    { type: "section", text: { type: "mrkdwn", text: `🛑 Stopped tracking PRs:\n${prList}` } },
    { type: "context", elements: [{ type: "mrkdwn", text: by }] },
  ]
}

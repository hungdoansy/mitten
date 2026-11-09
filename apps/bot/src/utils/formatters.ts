import { ATTACHMENT_COLOR, MAX_BODY_SCAN_LENGTH, MAX_TRUNCATION_LENGTH, EVENT_EMOJI } from "@/constants"
import { PROVIDERS, type PrEvent, type PrRef, type ProviderKind } from "@/providers/types"
import type { SlackSender } from "@/services/mentions"
import { type MentionTags, proseLineToMrkdwn, stripHtmlComments, tableLength, tableToMrkdwn } from "@/utils/markdown"
import { escapeMrkdwn } from "@/utils/slack"

export interface FormattedMessage {
  text: string
  blocks?: any[]
  attachments?: any[]
  /** Post under this name and avatar instead of mitten's. */
  sender?: SlackSender
}

/** How each person in an event is written: `<@U…>` when linked, else an escaped `@username`. */
export interface Mentions {
  actor: string
  /** A linked actor's Slack name and avatar: their comments, reviews, merges and closes post as them, unnamed. */
  sender?: SlackSender
  /** The linked people the body @-mentions, tagged in place of their host username. */
  inBody?: MentionTags
}

/** `acme/api#12` on GitHub, `group/sub/project!12` on GitLab — each host's own shorthand. */
export function refLabel(ref: Pick<PrRef, "kind" | "repoPath" | "number">): string {
  return `${ref.repoPath}${PROVIDERS[ref.kind].refSeparator}${ref.number}`
}

/** What each host calls the thing being reviewed. */
export function noun(kind: ProviderKind): string {
  return PROVIDERS[kind].noun
}

/** What a list of PRs is called, in each host's word: `PR`, `MRs`, `PRs and MRs`. */
export function nounFor(kinds: ProviderKind[]): string {
  const plural = kinds.length === 1 ? "" : "s"
  return [...new Set(kinds.map(noun))].map((word) => `${word}${plural}`).join(" and ")
}

/**
 * Pick the indefinite article for a word, so interpolated statuses read correctly
 * ("a pending OOO", "an active OOO"). Keyed on the first letter rather than a
 * fixed word list, so a status added later is handled without editing this.
 */
export function indefiniteArticle(word: string): "a" | "an" {
  return /^[aeiou]/i.test(word.trim()) ? "an" : "a"
}

export function truncateMarkdownContent(content: string, maxLength: number = MAX_TRUNCATION_LENGTH): string {
  if (!content || content.length <= maxLength) {
    return content
  }

  // Find a good truncation point that doesn't break markdown
  let truncateAt = maxLength - 3 // Reserve space for "..."

  // Try to find a good break point (end of sentence, line, or word)
  const breakPoints = [". ", "\n\n", "\n", " "]

  for (const breakPoint of breakPoints) {
    const lastBreak = content.lastIndexOf(breakPoint, truncateAt)
    if (lastBreak > maxLength * 0.7) {
      // Don't truncate too early
      truncateAt = lastBreak
      break
    }
  }

  // Check if we're in the middle of a markdown element
  const truncated = content.substring(0, truncateAt)

  // Simple check for unclosed markdown elements
  const boldMatches = truncated.match(/\*\*/g) || []
  const italicMatches = truncated.match(/\*/g) || []

  // If we have unclosed markdown, try to close it
  let result = truncated
  if (boldMatches.length % 2 !== 0) result += "**"
  if (italicMatches.length % 2 !== 0) result += "*"

  return `${result}...`
}

/**
 * What a fence's info string says about its block, shown as the block's first line: `suggestion`
 * for a review suggestion (GitHub's `suggestion`, GitLab's `suggestion:-0+0`), else the language
 * (`ts`). Slack has no language tags and would print the info string raw, so the fence itself
 * always goes out bare.
 */
function fenceLabel(info: string): string | null {
  if (/^suggestion\b/.test(info)) return "suggestion"
  return /^[\w+#.-]+/.exec(info)?.[0] ?? null
}

/**
 * Turn an escaped markdown body into Slack mrkdwn. Slack has no nested quotes, so the body is not
 * wrapped in one: a `>` line in the comment becomes a Slack quote instead. Code stays verbatim,
 * tables become aligned code blocks, and a line that held only markup (`<details>`) goes. Blank
 * lines at either end are dropped, and runs of them inside kept to one.
 */
export function formatBodyForSlack(content: string, tags?: MentionTags): string {
  const lines: string[] = []
  let inCodeBlock = false
  const source = content
    .replace(/^\s*\n/, "")
    .replace(/\n\s*$/, "")
    .split("\n")

  for (let i = 0; i < source.length; i++) {
    const line = source[i] ?? ""
    const trimmed = line.trim()
    const table = inCodeBlock ? 0 : tableLength(source, i)
    if (inCodeBlock) {
      // A bare run of backticks closes the block; anything else is code, kept verbatim.
      if (/^`{3,}$/.test(trimmed)) {
        inCodeBlock = false
        lines.push("```")
      } else {
        lines.push(line)
      }
    } else if (trimmed.startsWith("```") && !(trimmed.length > 6 && trimmed.endsWith("```"))) {
      inCodeBlock = true
      const label = fenceLabel(trimmed.slice(3).trim())
      lines.push("```")
      // The body is already escaped, so the label's `>` is too.
      if (label) lines.push(`&gt; ${label}`)
    } else if (table) {
      lines.push(...tableToMrkdwn(source.slice(i, i + table)))
      i += table - 1
    } else {
      const converted = proseLineToMrkdwn(line, tags)
      if (converted.trim()) lines.push(converted)
      else if (!trimmed && lines.length > 0 && lines.at(-1) !== "") lines.push("")
    }
  }
  // Truncation can cut a body inside a block; close it so the rest of the message renders.
  if (inCodeBlock) lines.push("```")
  while (lines.at(-1) === "") lines.pop()

  return lines.join("\n")
}

/**
 * A user-written body: comments dropped and cut on visible characters first, then escaped and
 * converted, so no entity is cut mid-encode.
 */
function bodyText(body: string | undefined, tags?: MentionTags): string | null {
  const visible = body && stripHtmlComments(body.slice(0, MAX_BODY_SCAN_LENGTH))
  if (!visible?.trim()) return null
  return formatBodyForSlack(escapeMrkdwn(truncateMarkdownContent(visible)), tags) || null
}

/** Choices that depend on the thread a post lands in, not on the event. */
export interface FormatOptions {
  /** The thread tracks more than one PR, so a link names the PR it is about. */
  sharedThread?: boolean
}

/**
 * A header line above a colored attachment that holds the user's own text. The header is a
 * top-level block; with none (a linked commenter posting as themselves) the top-level
 * text stays empty, since Slack prints it above the attachment, and the summary rides in `fallback`.
 */
function headedPost(
  header: string | null,
  summary: string,
  attachment: Record<string, unknown> | null,
  sender: SlackSender | undefined
): FormattedMessage {
  return {
    text: header ? summary : "",
    ...(header && { blocks: [{ type: "section", text: { type: "mrkdwn", text: header } }] }),
    ...(attachment && { attachments: [{ ...attachment, fallback: summary }] }),
    ...(sender && { sender }),
  }
}

export function formatCommented(
  event: Extract<PrEvent, { type: "commented" }>,
  mentions: Mentions,
  options: FormatOptions = {}
): FormattedMessage {
  const label = options.sharedThread ? `View ${escapeMrkdwn(refLabel(event.ref))}` : "View"
  const body = bodyText(event.body, mentions.inBody)
  // A linked commenter is the post's sender, so no header is left to say who.
  const header = mentions.sender ? null : `${EVENT_EMOJI.COMMENTED} ${mentions.actor}`
  // The attachment's blocks keep the View link in a context line. Slack rejects a section with
  // empty text, so no body, no section.
  const attachment = {
    color: ATTACHMENT_COLOR,
    blocks: [
      ...(body ? [{ type: "section", text: { type: "mrkdwn", text: body } }] : []),
      { type: "context", elements: [{ type: "mrkdwn", text: `<${event.url}|${label}>` }] },
    ],
  }
  return headedPost(header, `${event.actor.username} commented on ${refLabel(event.ref)}`, attachment, mentions.sender)
}

const VERDICTS = {
  approved: { emoji: EVENT_EMOJI.APPROVED, done: "approved", verb: "approved" },
  changes_requested: { emoji: EVENT_EMOJI.CHANGES_REQUESTED, done: "requested changes", verb: "requested changes on" },
  commented: { emoji: EVENT_EMOJI.REVIEWED, done: "reviewed", verb: "reviewed" },
  unapproved: { emoji: EVENT_EMOJI.UNAPPROVED, done: "removed approval", verb: "removed approval from" },
} as const

export function formatReviewed(event: Extract<PrEvent, { type: "reviewed" }>, mentions: Mentions): FormattedMessage {
  const verdict = VERDICTS[event.state]
  const body = bodyText(event.body, mentions.inBody)
  // `✅ @user approved`, or `✅ Approved` when the post goes out as the linked reviewer.
  const said = mentions.sender
    ? verdict.done.charAt(0).toUpperCase() + verdict.done.slice(1)
    : `${mentions.actor} ${verdict.done}`
  return headedPost(
    `${verdict.emoji} ${said}`,
    `${event.actor.username} ${verdict.verb} ${refLabel(event.ref)}`,
    // The header's emoji carries the verdict; the bar is the same gray as every attachment.
    body ? { color: ATTACHMENT_COLOR, text: body, mrkdwn_in: ["text" as const] } : null,
    mentions.sender
  )
}

/**
 * `🎉 @user merged`, or `🎉 Merged` when the post goes out as the linked user. A thread that tracks
 * several PRs also names this one: `🎉 @user merged acme/api#12`.
 */
function stateChange(
  event: Extract<PrEvent, { type: "merged" | "closed" | "reopened" }>,
  mentions: Mentions,
  emoji: string,
  options: FormatOptions
): FormattedMessage {
  const said = mentions.sender
    ? event.type.charAt(0).toUpperCase() + event.type.slice(1)
    : `${mentions.actor} ${event.type}`
  const which = options.sharedThread ? ` <${event.ref.url}|${escapeMrkdwn(refLabel(event.ref))}>` : ""
  return headedPost(`${emoji} ${said}${which}`, `${refLabel(event.ref)} ${event.type}`, null, mentions.sender)
}

export function formatPushed(event: Extract<PrEvent, { type: "pushed" }>, mentions: Mentions): FormattedMessage {
  return {
    text: "",
    attachments: [
      {
        color: ATTACHMENT_COLOR,
        fallback: `${event.actor.username} pushed changes to ${refLabel(event.ref)}`,
        text: `${mentions.actor} pushed changes`,
        mrkdwn_in: ["text" as const],
      },
    ],
  }
}

/** Posted as mitten just before someone's first post in a thread. */
export function formatJoinNotice(mention: string): FormattedMessage {
  const said = `${EVENT_EMOJI.JOINED} ${mention} joined the thread`
  return { text: said, blocks: [{ type: "context", elements: [{ type: "mrkdwn", text: said }] }] }
}

export function formatEvent(event: PrEvent, mentions: Mentions, options: FormatOptions = {}): FormattedMessage {
  switch (event.type) {
    case "commented":
      return formatCommented(event, mentions, options)
    case "reviewed":
      return formatReviewed(event, mentions)
    case "merged":
      return stateChange(event, mentions, EVENT_EMOJI.MERGED, options)
    case "closed":
      return stateChange(event, mentions, EVENT_EMOJI.CLOSED, options)
    case "reopened":
      return stateChange(event, mentions, EVENT_EMOJI.REOPENED, options)
    case "pushed":
      return formatPushed(event, mentions)
  }
}

import { type PrRef, refKey } from "@/providers/types"

/**
 * The Slack error code behind a failure, if there is one. A failed Web API call can surface as the
 * code string, as a `{ ok: false, error }` result, or as the client's thrown platform error, which
 * nests the result under `data`.
 */
export function slackErrorCode(failure: unknown): string | undefined {
  if (typeof failure === "string") return failure
  if (!failure || typeof failure !== "object") return undefined

  const { error, data } = failure as { error?: unknown; data?: { error?: unknown } }
  for (const candidate of [error, data?.error]) {
    if (typeof candidate === "string") return candidate
  }
  return undefined
}

const MRKDWN_ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;" }

/**
 * Make user-written text inert inside mrkdwn. Slack only parses mentions and broadcasts
 * (`<!here>`, `<@U…>`, `<!subteam^…>`) between angle brackets, so encoding those, and `&` with
 * them, is enough to stop a PR title or username from pinging anyone.
 */
export function escapeMrkdwn(text: string): string {
  return text.replace(/[&<>]/g, (char) => MRKDWN_ENTITIES[char] ?? char)
}

/**
 * Which `message` event subtypes the channel listener acts on. A plain message has none; a message
 * with an attached file arrives as `file_share` yet still carries the text and its links. The rest,
 * edits above all, are dropped: a link unfurl lands as `message_changed` and would track the PR twice.
 */
export function isProcessableMessageSubtype(subtype: string | undefined): boolean {
  return subtype === undefined || subtype === "" || subtype === "file_share"
}

const LINK_OR_MENTION = /<[^>]*>/g
const BARE_URL = /https?:\/\/\S+/g

/**
 * Whether the message's own words ask for a review. Links and mentions are cut out first, so a repo
 * called `code-review` does not count, and the whole-word match keeps out "preview" and "reviewed".
 */
export function asksForReview(text: string): boolean {
  const words = text.replace(LINK_OR_MENTION, " ").replace(BARE_URL, " ")
  return /\breview\b/i.test(words)
}

/**
 * The refs from one message that still need tracking, in message order and one per PR. Re-tracking
 * a PR that is already live would post a second confirmation and move its thread, leaving the old
 * thread's updates stranded, so tracked identities and repeats (even differently spelled links) are
 * both dropped.
 */
export function selectUntrackedRefs(refs: PrRef[], trackedKeys: ReadonlySet<string>): PrRef[] {
  const taken = new Set(trackedKeys)
  const fresh: PrRef[] = []
  for (const ref of refs) {
    const key = refKey(ref)
    if (taken.has(key)) continue
    taken.add(key)
    fresh.push(ref)
  }
  return fresh
}

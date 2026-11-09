import type { ReactionName } from "@/constants"
import type { PrEvent, PrRef, ProviderKind } from "@/providers/types"
import type { SlackSender } from "@/services/mentions"

/** One PR an untrack stopped, as its confirmation lists it. */
export type UntrackedPr = Pick<PrRef, "kind" | "url" | "repoPath" | "number">

/**
 * What the outbox carries: what to say, never how Slack shows it. Producers (the git worker,
 * `untrack()`, the tracking handler) build notices; only the outbox worker renders them, through
 * `services/slack/render.ts`, just before sending.
 */

/** The people in a git event, already resolved. Body tags are pairs: Bull keeps JSON, and a Map does not survive it. */
export interface NoticeMentions {
  actor: string
  sender?: SlackSender
  inBody?: [string, string][]
}

/** Who stopped a tracking, and from where; the confirmation says both. */
export interface UntrackActor {
  slackUserId: string
  source: "slack" | "console"
}

export type Notice =
  /** A git event posted into a tracking's thread. */
  | { kind: "event"; event: PrEvent; mentions: NoticeMentions; sharedThread: boolean }
  /** Someone's first post in a thread, announced as mitten just before it. */
  | { kind: "joined"; mention: string }
  /** "Now tracking", with each PR's title, or null when the host would not show it. */
  | { kind: "tracked"; lines: { ref: PrRef; title: string | null }[] }
  /** "Stopped tracking", with who stopped it. */
  | { kind: "untracked"; prs: UntrackedPr[]; actor: UntrackActor }
  /** The root message's state badge. */
  | { kind: "reaction"; action: "add" | "remove"; messageTs: string; emoji: ReactionName }

/** A notice rendered as a message, as opposed to a reaction. */
export type PostNotice = Exclude<Notice, { kind: "reaction" }>

/** One job in a channel's outbox queue. */
export interface OutboxJob {
  /** The delivered-marker key; also the Bull job id. See `services/outbox/keys.ts`. */
  key: string
  channelId: string
  /** The thread a post goes into; absent for a reaction. */
  threadTs?: string
  notice: Notice
  /** The git delivery an `event` notice came from: its timeline row and logs. */
  delivery?: {
    provider: ProviderKind
    deliveryId: string
    providerEventId: string
    trackingId: number
    prUrl: string
  }
}

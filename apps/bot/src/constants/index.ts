/** Buttons carry the provider in their `value`, so one action serves every provider. */
export const ACTIONS = {
  LINK_ACCOUNT: "link_account",
  UNLINK_ACCOUNT: "unlink_account",
} as const

export const SHORTCUTS = {
  TRACK_PRS: "track_prs_shortcut",
  UNTRACK_PRS: "untrack_prs_shortcut",
} as const

/**
 * The reactions mitten reads and sets, by their Slack names. `TRACK` and `MERGED` are custom: a
 * workspace uploads them from `assets/emoji/` under exactly these names (the setup guide's step).
 */
export const REACTIONS = {
  /** Reacting with it to a message tracks the PRs that message links. */
  TRACK: "mitten",
  /** Set on a thread's root message when its PR merges. */
  MERGED: "pr-merged",
  /** Set on a thread's root message when its PR closes, and taken away when it reopens. */
  CLOSED: "x",
} as const

export type ReactionName = (typeof REACTIONS)[keyof typeof REACTIONS]

/** What heads each post in a PR's thread, by what happened. A `:name:` or the character; Slack shows both. */
export const EVENT_EMOJI = {
  COMMENTED: ":speech_balloon:",
  APPROVED: ":white_check_mark:",
  CHANGES_REQUESTED: ":pencil2:",
  /** A review that neither approves nor asks for changes. */
  REVIEWED: ":speech_balloon:",
  UNAPPROVED: ":heavy_minus_sign:",
  MERGED: "🎉",
  CLOSED: "🔒",
  REOPENED: "🔓",
  JOINED: ":wave:",
  /** Before the link an image in a comment becomes. */
  IMAGE: ":frame_with_picture:",
} as const

/** What starts mitten's own replies and pages, so one kind of outcome reads the same everywhere. */
export const REPLY_EMOJI = {
  DONE: "✅",
  FAILED: "❌",
  WARNING: "⚠️",
  UNKNOWN: "❔",
  LINK: "🔗",
  STOPPED: "🛑",
  PAUSED: "⏸️",
  MITTEN: "🧤",
} as const

export const COMMANDS = {
  /** The one slash command. Every verb is a subcommand, shared with `@mitten`. */
  MITTEN: "/mitten",
} as const

export const MAX_TRUNCATION_LENGTH = 500

/**
 * PRs one message can track. Each new one costs a host API read for its title, all in parallel,
 * so a message pasted full of links would otherwise fire hundreds of reads at once.
 */
export const MAX_TRACKED_PER_MESSAGE = 10

/**
 * How much of a comment or review body is read at all. Only 500 characters are shown, and GitLab
 * allows a million, so the rest is cut before any regex runs over it.
 */
export const MAX_BODY_SCAN_LENGTH = 20_000

/** How long a person's activity stays on the console's user page; the daily cleanup deletes older lines. */
export const USER_ACTIVITY_DAYS = 90

/** The bar beside every attachment: one gray, whatever the event. */
export const ATTACHMENT_COLOR = "#9ca3af"

/** What a paused bot tells someone who asked it for something (`services/pause.ts`). */
export const PAUSED_TEXT = `${REPLY_EMOJI.PAUSED} mitten is paused by an admin, so it is not tracking or posting right now.`

/** What someone is told, once per channel, when they try to track in a channel mitten is off in. */
export const CHANNEL_OFF_TEXT = "mitten is off in this channel. A mitten admin can turn it on."

/** An untrack in a channel mitten is off in, where the person started none of the PRs. */
export const CHANNEL_OFF_UNTRACK_TEXT = "mitten is off in this channel. You can only stop PRs you started."

/** What the person who invited mitten is told when the channel starts off. */
export const channelWaitingText = (channelName: string | null): string =>
  `mitten is off in ${channelName ? `#${channelName}` : "this channel"} until a mitten admin turns it on. You'll be able to track PRs here then.`

/** The Slack events that keep `slack_channels` current (`handlers/channels.ts`). The pause gate lets them through. */
export const CHANNEL_EVENTS: ReadonlySet<string> = new Set([
  "member_joined_channel",
  "member_left_channel",
  "channel_shared",
  "channel_unshared",
])

/** What someone is told, once, when tracking is off for them. */
export const PERSON_OFF_TEXT = "A mitten admin has turned off tracking for you."

/** An untrack by someone tracking is off for, where they started none of the PRs. */
export const PERSON_OFF_UNTRACK_TEXT = "Tracking is off for you. You can only stop PRs you started."

/** When Slack cannot say who asked, or what the channel is: nothing is tracked. */
export const ACCESS_UNKNOWN_TEXT =
  "mitten could not check who may track PRs here. If mitten is not in this channel, invite it first; otherwise try again in a minute."

/** The App Home line saying whether this person may track. */
export const HOME_MAY_TRACK_TEXT = "You can track PRs."
export const HOME_MAY_NOT_TRACK_TEXT = "Tracking is off for you. Ask a mitten admin to turn it on."

/** What a person refused earlier is told when an admin turns tracking on for them. */
export const PERSON_ON_TEXT = "A mitten admin turned on tracking for you. Paste a PR link to start."

/** What someone is told when disconnecting an account fails, from `/mitten unlink` or App Home. */
export const unlinkFailedText = (providerName: string): string =>
  `${REPLY_EMOJI.FAILED} Failed to disconnect your ${providerName} account. Please try again.`

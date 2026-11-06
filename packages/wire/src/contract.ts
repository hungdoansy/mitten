import type { DeliveryStatus, TrackingStatus } from "./filters"
import type { Provider } from "./providers"

/**
 * What the bot's `/admin` API takes and returns. The console is its only client; both import
 * these types so a field renamed on one side fails the other's typecheck.
 *
 * Every timestamp is epoch milliseconds: JSON has no date type, and a number needs no parsing.
 */

/** The `aud` claim of the console's per-request JWT. */
export const ADMIN_JWT_AUDIENCE = "mitten-admin"

/** How long a console-minted JWT lives. One request's worth, plus clock skew. */
export const ADMIN_JWT_TTL_SECONDS = 60

/** A tracking with no post for this many days counts as quiet. */
export const QUIET_AFTER_DAYS = 14

/** Vietnam: the time zone usage buckets are cut in, and the console renders every date in. */
export const VN_TIME_ZONE = "Asia/Ho_Chi_Minh"

/** What every write answers, in words an admin reads as-is. */
export interface ActionResult {
  ok: boolean
  message: string
}

/** The audit log's action names, and how the Audit page labels them. */
export const AUDIT_ACTIONS = {
  stop_tracking: "Stopped tracking",
  unlink_account: "Unlinked account",
  retry_job: "Retried job",
  retry_failed: "Retried failed jobs",
  check_stale: "Checked PRs against hosts",
  pause: "Paused the bot",
  resume: "Resumed the bot",
  save_settings: "Changed a setting",
  set_channel: "Switched a channel",
  set_user_tracking: "Switched someone's tracking",
} as const

export type AuditAction = keyof typeof AUDIT_ACTIONS

export interface Paged<T> {
  total: number
  page: number
  size: number
  rows: T[]
}

/** A Slack channel; `name` is null when neither the database nor Slack knew it. */
export interface ChannelRef {
  id: string
  name: string | null
}

export interface SlackPerson {
  name: string
  avatarUrl: string | null
}

export interface HealthCheck {
  name: string
  ok: boolean
  detail: string
}

/** Who paused the bot, and when. Null while it runs. */
export interface PauseState {
  byEmail: string
  bySlackUserId: string
  at: number
}

/**
 * Who may use mitten where, as an admin sets it on the console's Settings page. Channel defaults
 * apply when mitten joins a channel; the per-kind defaults apply to every person with no switch
 * of their own.
 */
export interface AccessSettingValues {
  newChannelsOn: boolean
  sharedChannelsOn: boolean
  membersMayTrack: boolean
  guestsMayTrack: boolean
  externalMayTrack: boolean
  dmAdminsOnApproval: boolean
}

/** The values with no row saved yet: guests, other organizations and shared channels start off. */
export const DEFAULT_ACCESS_SETTINGS: AccessSettingValues = {
  newChannelsOn: true,
  sharedChannelsOn: false,
  membersMayTrack: true,
  guestsMayTrack: false,
  externalMayTrack: false,
  dmAdminsOnApproval: true,
}

/** Each setting's name, as the Settings page and the audit log show it. */
export const ACCESS_SETTING_LABELS: Record<keyof AccessSettingValues, string> = {
  newChannelsOn: "Turn mitten on in new channels",
  sharedChannelsOn: "Turn mitten on in channels shared with other organizations",
  membersMayTrack: "Full members can track PRs",
  guestsMayTrack: "Guests can track PRs",
  externalMayTrack: "People from other organizations can track PRs",
  dmAdminsOnApproval: "DM admins when something needs approval",
}

/** `GET /admin/settings`: the values, the version a save must name, and who each default covers. */
export interface AccessSettingsView {
  values: AccessSettingValues
  version: number
  updatedByEmail: string | null
  updatedAt: number | null
  /** People on the Users page with no switch of their own, by kind: whom a default change reaches. */
  withoutSwitch: Record<SlackUserKind, number>
  /** Channels mitten is in now: a channel default never changes them. */
  channelsIn: number
}

/** `SlackUserKind` in the schema: a full member, a guest of this workspace, or someone from another organization. */
export const SLACK_USER_KINDS = ["MEMBER", "GUEST", "EXTERNAL"] as const
export type SlackUserKind = (typeof SLACK_USER_KINDS)[number]

/** `GET /admin/channels` row: a channel mitten is or was in. */
export interface ChannelRow {
  id: string
  name: string | null
  isPrivate: boolean
  isShared: boolean
  enabled: boolean
  /** Started off, and no admin has acted on it yet. */
  waiting: boolean
  memberOfChannel: boolean
  enabledByEmail: string | null
  tracking: number
  joinedAt: number
  lastActivityAt: number | null
}

/** `GET /admin/channels?status&shared&q&page&size` */
export interface ChannelList extends Paged<ChannelRow> {
  newChannelsOn: boolean
  sharedChannelsOn: boolean
}

/** One person's tracking switch as the console shows it: the answer, and where it comes from. */
export interface TrackingSwitch {
  mayTrack: boolean
  /** `default`: the setting for their kind; `admin`: an admin set it on them. */
  source: "default" | "admin"
  setByEmail: string | null
  setAt: number | null
}

/** `GET /admin/users` row: someone who has used mitten, or tried to. */
export interface UserRow {
  id: string
  name: string | null
  avatarUrl: string | null
  kind: SlackUserKind
  tracking: TrackingSwitch
  refusedAt: number | null
  accounts: { provider: Provider; host: string; username: string }[]
  /** Trackings they started that are still tracking. */
  trackingNow: number
  lastActiveAt: number
}

/** `GET /admin/users?kind&tracking&refused&q&page&size` */
export interface UserList extends Paged<UserRow> {
  defaults: Record<SlackUserKind, boolean>
}

/** `user_activity_kind` in the schema. */
export type ActivityKind = "TRACKED" | "UNTRACKED" | "REFUSED" | "LINKED" | "UNLINKED" | "COMMAND" | "SWITCH_CHANGED"

export interface ActivityRow {
  id: number
  kind: ActivityKind
  channel: ChannelRef | null
  prUrl: string | null
  detail: string | null
  at: number
}

/** `GET /admin/users/:id?page&size`: the person, their trackings and a page of their activity. */
export interface UserDetail {
  user: UserRow & { firstSeenAt: number }
  defaultForKind: boolean
  trackingsStarted: number
  activity: Paged<ActivityRow>
}

/** What the bot says about itself: version, the URLs hosts must be configured with, and whether it is paused. */
export interface BotStatus {
  version: string
  startedAt: number
  baseUrl: string
  providers: { kind: string; host: string; webhookUrl: string; oauthCallbackUrl: string | null }[]
  paused: PauseState | null
}

/**
 * The last check against the hosts: every tracking whose PR the host reports merged or closed.
 * Such trackings stay TRACKING when the bot missed the webhook.
 */
export interface StaleCheck {
  checkedAt: number
  checked: number
  stale: { trackingId: number; state: "closed" | "merged" }[]
  /** PRs the host could not answer for: no access, deleted, or a transport error. */
  unreachable: number
}

/** When a provider's webhook last arrived, by whether its signature verified. */
export interface WebhookSeen {
  provider: string
  acceptedAt: number | null
  rejectedAt: number | null
}

export interface PrRef {
  id: number
  provider: Provider
  repoPath: string
  number: number
}

export interface Post {
  id: number
  eventType: string
  deliveryStatus: DeliveryStatus
  errorMessage: string | null
  retryCount: number
  createdAt: number
  updatedAt: number
}

/** `GET /admin/status`: the little the console's sidebar shows on every page. */
export interface SidebarStatus {
  /** Channels waiting for an admin to turn mitten on. */
  waitingChannels: number
  /** People refused who have no switch of their own yet. */
  refusedPeople: number
  paused: PauseState | null
  /** Null when Redis could not be read. */
  failedJobs: number | null
}

/** `GET /admin/overview` */
export interface Overview {
  checks: HealthCheck[]
  paused: PauseState | null
  /** Null when Redis could not be read. */
  failedJobs: number | null
  staleCheck: { checkedAt: number; stale: number } | null
  tracking: number
  allTracked: number
  linked: Record<Provider, number>
  posted24h: number
  failed24h: number
  quiet: number
  recent: (Post & { tracking: PrRef })[]
}

export interface TrackingRow extends PrRef {
  /** Already passed through `safeExternalUrl`. */
  url: string | null
  trackingStatus: TrackingStatus
  channel: ChannelRef
  threadTs: string | null
  updatedAt: number
  lastPostAt: number | null
  /** What the last check against the hosts found, when it found the PR merged or closed. */
  closedAs: "closed" | "merged" | null
}

/** `GET /admin/trackings?q&provider&channel&status&quiet&stale&page&size` */
export interface TrackingList extends Paged<TrackingRow> {
  /** The channel filter's choices: every channel anything was ever tracked in. */
  channels: ChannelRef[]
  /** Every still-tracking id the quiet or stale filter matches, for "stop all"; empty otherwise. */
  stopIds: number[]
  /** Sent with `stale=1`; null when no check has run. */
  staleCheck: StaleCheck | null
  /** Slack could not be asked, so some channel names are missing. */
  slackUnavailable: boolean
}

/** The newest posts a tracking's page shows. A busy PR's whole history is rarely the question. */
export const TIMELINE_LIMIT = 100

/** `GET /admin/trackings/:id` */
export interface TrackingDetail extends PrRef {
  url: string | null
  host: string
  trackingStatus: TrackingStatus
  channel: ChannelRef
  threadTs: string | null
  createdAt: number
  createdBy: { id: string; person: SlackPerson | null } | null
  delivered: number
  failed: number
  /** The newest posts, newest first. */
  timeline: Post[]
}

export interface AccountRow {
  id: number
  slackUserId: string
  person: SlackPerson | null
  provider: Provider
  host: string
  username: string
  avatarUrl: string | null
  createdAt: number
}

/** `GET /admin/accounts?q&provider&page&size` */
export interface AccountList extends Paged<AccountRow> {
  slackUnavailable: boolean
}

export interface AuditEntry {
  id: number
  actorEmail: string
  action: string
  target: string
  ok: boolean
  message: string
  createdAt: number
}

/** `GET /admin/audit?action&actor&outcome&page&size` */
export interface AuditList extends Paged<AuditEntry> {
  /** The admin filter's choices: everyone who has acted. */
  actors: string[]
}

/** How far back the Usage page's weekly and daily charts reach. */
export const USAGE_WEEKS = 12
export const USAGE_DAYS = 14

/** `GET /admin/usage`. Buckets are the start of the local week or day, as epoch ms. */
export interface Usage {
  weekly: { bucket: number; count: number }[]
  daily: { bucket: number; status: string; count: number }[]
  repos: { provider: Provider; repoPath: string; count: number }[]
  channels: { channel: ChannelRef; count: number }[]
  events: { eventType: string; count: number }[]
}

export interface QueueCounts {
  name: string
  /** The Slack channel a send queue posts to; null for the bot's fixed queues. */
  channel: ChannelRef | null
  waiting: number
  active: number
  delayed: number
  failed: number
}

export interface FailedJob {
  queue: string
  id: string
  name: string
  /** One line saying what the job was for, in the admin's terms. */
  summary: string
  reason: string
  attempts: number
  failedAt: number | null
  channel: ChannelRef | null
  prUrl: string | null
}

/** `GET /admin/health` */
export interface Health {
  checks: HealthCheck[]
  bot: BotStatus
  /** Null when Redis could not be read. */
  queues: QueueCounts[] | null
  failedJobs: FailedJob[]
  failedPosts: number
  webhooks: WebhookSeen[] | null
}

export type ScopeReport = { ok: true; granted: string[]; missing: string[] } | { ok: false; error: string }

/** `GET /admin/setup` */
export interface Setup {
  bot: BotStatus
  scopes: ScopeReport
  tracked: number
  webhooks: WebhookSeen[]
}

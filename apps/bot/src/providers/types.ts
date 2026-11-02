/**
 * The boundary between mitten's core and the git hosts it talks to. Everything outside
 * `src/providers/` speaks these types; only the adapters know GitHub's or GitLab's shapes.
 */

export type ProviderKind = "github" | "gitlab"

/** Identity of one PR/MR. repoPath is lowercase; GitLab paths may nest (group/sub/project). */
export interface PrRef {
  kind: ProviderKind
  /** "github.com", "gitlab.acme.io" — lowercase, no scheme, no port unless non-default */
  host: string
  /** "acme/api", "platform/backend/api" */
  repoPath: string
  /** GitHub PR number, GitLab MR iid */
  number: number
  /** canonical web URL, as the host spells it */
  url: string
}

export interface Actor {
  providerUserId: string
  username: string
  /** A service account (dependabot, a GitLab project token): never announced as joining a thread. */
  bot?: true
}

export type PrEvent =
  | { type: "pushed"; ref: PrRef; actor: Actor; headSha: string; compareUrl?: string; commitCount?: number }
  | { type: "merged"; ref: PrRef; actor: Actor }
  | { type: "closed"; ref: PrRef; actor: Actor }
  | { type: "reopened"; ref: PrRef; actor: Actor }
  | {
      type: "reviewed"
      ref: PrRef
      actor: Actor
      state: "approved" | "changes_requested" | "commented" | "unapproved"
      body?: string
      url?: string
      /** The PR author's provider user id, so a linked author is mentioned on someone else's review. */
      authorId?: string
      /** Usernames the body @-mentions, by the host's own rules; a linked one is tagged in Slack. */
      mentioned?: string[]
    }
  | {
      type: "commented"
      ref: PrRef
      actor: Actor
      body: string
      url: string
      path?: string
      authorId?: string
      /** Usernames the body @-mentions, by the host's own rules; a linked one is tagged in Slack. */
      mentioned?: string[]
    }

/** Each event carries the delivery it came from, for idempotency. */
export interface ParsedDelivery {
  deliveryId: string
  providerEventId: string
  events: PrEvent[]
}

export interface PrSnapshot {
  ref: PrRef
  title: string
  state: "open" | "closed" | "merged"
  draft: boolean
  author: Actor
}

export interface LinkedIdentity {
  providerUserId: string
  username: string
  accessToken: string
  avatarUrl?: string
}

export interface RawRequest {
  headers: Record<string, string | undefined>
  rawBody: Buffer
}

export interface ProviderAdapter {
  readonly kind: ProviderKind
  readonly host: string
  /** Every PR/MR link on this adapter's host in a Slack message (raw text incl. <url|label> markup). */
  matchUrls(text: string): PrRef[]
  /** Constant-time check of signature or token. False → 401, nothing enqueued. */
  verifyWebhook(req: RawRequest): boolean
  /**
   * The lowercase request headers `parseWebhook` reads. Only these are enqueued, so a header
   * that carries a secret (GitLab's token, GitHub's signature) never lands in Redis job data.
   */
  readonly parseHeaders: readonly string[]
  /** Runs in the worker, not the route. Unhandled event types → { events: [] }. */
  parseWebhook(req: RawRequest): ParsedDelivery
  /** null on 404 or no access; throws only on transport errors. */
  getPr(ref: PrRef): Promise<PrSnapshot | null>
  /**
   * Reads a parsed event's facts back from the host before it posts, for a provider whose webhook
   * secret is shared too widely to trust a payload alone. The event as confirmed (its actor and
   * body may be replaced by the host's), or null to drop it. Absent: events post as parsed.
   */
  confirmEvent?(event: PrEvent): Promise<PrEvent | null>
  /** Absent when this provider's OAuth env is unset. */
  readonly oauth?: {
    authorizeUrl(state: string): string
    exchange(code: string): Promise<LinkedIdentity>
    revoke(accessToken: string): Promise<void>
  }
}

/** The Prisma `Provider` enum value for a kind. */
export type ProviderColumn = "GITHUB" | "GITLAB"

export function providerColumn(kind: ProviderKind): ProviderColumn {
  return kind === "github" ? "GITHUB" : "GITLAB"
}

export function providerKind(column: ProviderColumn): ProviderKind {
  return column === "GITHUB" ? "github" : "gitlab"
}

/** One PR's identity as a string; two spellings of one PR share it. */
export function refKey(ref: Pick<PrRef, "kind" | "host" | "repoPath" | "number">): string {
  return `${ref.kind}|${ref.host}|${ref.repoPath}|${ref.number}`
}

/** A stored tracking's identity columns, back as a PrRef. */
export function refFromColumns(row: {
  provider: ProviderColumn
  host: string
  repoPath: string
  number: number
  url: string
}): PrRef {
  return { kind: providerKind(row.provider), host: row.host, repoPath: row.repoPath, number: row.number, url: row.url }
}

/** "GitHub", "GitLab" — how a provider is named to people. */
export function providerName(kind: ProviderKind): string {
  return kind === "github" ? "GitHub" : "GitLab"
}

/** Parse a provider named by a person (`link GitLab`), or undefined for anything else. */
export function parseProvider(text: string | undefined): ProviderKind | undefined {
  const lowered = text?.toLowerCase()
  return lowered === "github" || lowered === "gitlab" ? lowered : undefined
}

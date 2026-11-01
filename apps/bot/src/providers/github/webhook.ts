import crypto from "node:crypto"

import { githubMentions } from "@/providers/mentions"
import type { Actor, ParsedDelivery, PrEvent, PrRef, RawRequest } from "@/providers/types"

const BOT_LOGINS = new Set([
  "dependabot[bot]",
  "dependabot",
  "github-actions[bot]",
  "github-actions",
  "renovate[bot]",
  "renovate",
  "codecov[bot]",
  "snyk-bot",
  "claude[bot]",
  "claude",
])

/** `{ mentioned }` when the body @-mentions anyone, else nothing, so a plain comment's shape is unchanged. */
function mentionsIn(body: unknown): { mentioned: string[] } | Record<string, never> {
  const mentioned = typeof body === "string" ? githubMentions(body) : []
  return mentioned.length ? { mentioned } : {}
}

export function isBot(login: string): boolean {
  return BOT_LOGINS.has(login) || login.endsWith("[bot]")
}

/**
 * Verify a GitHub webhook's `x-hub-signature-256` header against the raw body.
 *
 * A missing signature always fails — callers must reject the request, never skip
 * verification. The compare is constant-time via `crypto.timingSafeEqual` over
 * equal-length buffers.
 *
 * The raw header type is accepted (`string | string[] | undefined`): a non-string
 * value (absent header, or an array from a duplicated header) is rejected before any
 * buffer is allocated, and the trimmed string length is checked against the fixed
 * `sha256=`+64-hex length first — so an oversized header can never trigger a large
 * `Buffer.from` allocation (DoS guard).
 *
 * @param rawBody Raw request body bytes the signature was computed over.
 * @param signature Value of the `x-hub-signature-256` header, as Express exposes it.
 * @param secret Configured webhook secret.
 * @returns True only when the signature is present, well-formed, and matches.
 */
export function verifyGitHubSignature(
  rawBody: Buffer,
  signature: string | string[] | undefined,
  secret: string
): boolean {
  if (typeof signature !== "string") return false
  const trimmed = signature.trim()
  if (!trimmed) return false

  const expected = `sha256=${crypto.createHmac("sha256", secret).update(rawBody).digest("hex")}`
  if (trimmed.length !== expected.length) return false

  const received = Buffer.from(trimmed)
  const expectedBuf = Buffer.from(expected)
  if (received.length !== expectedBuf.length) return false

  return crypto.timingSafeEqual(received, expectedBuf)
}

export type WebhookBodyResult =
  | { ok: true; payload: any }
  | { ok: false; reason: "invalid_signature" }
  | { ok: false; reason: "invalid_json"; error: unknown }

/**
 * Verify a raw webhook body against its signature, then parse it as JSON.
 *
 * Verification always runs first, so an unverified payload never reaches
 * `JSON.parse`. A body that is not a Buffer (wrong content type, so the raw
 * body parser skipped it) is rejected as an unsigned request rather than
 * thrown at the HMAC, which would surface as a 500 instead of a 401.
 *
 * @param rawBody Request body as the raw body parser left it.
 * @param signature Value of the `x-hub-signature-256` header, as Express exposes it.
 * @param secret Configured webhook secret.
 * @returns The parsed payload, or the reason the delivery was rejected.
 */
export function verifyAndParseWebhookBody(
  rawBody: unknown,
  signature: string | string[] | undefined,
  secret: string
): WebhookBodyResult {
  if (!Buffer.isBuffer(rawBody) || !verifyGitHubSignature(rawBody, signature, secret)) {
    return { ok: false, reason: "invalid_signature" }
  }

  try {
    return { ok: true, payload: JSON.parse(rawBody.toString("utf8")) }
  } catch (error) {
    return { ok: false, reason: "invalid_json", error }
  }
}

export function getGitHubEventId(payload: any): string {
  return (
    payload.pull_request?.number?.toString() ||
    payload.issue?.number?.toString() ||
    payload.review?.id?.toString() ||
    payload.comment?.id?.toString() ||
    "unknown"
  )
}

/** GitHub event types the adapter turns into PrEvents; every other type parses to none. */
const HANDLED_EVENTS = new Set(["pull_request", "pull_request_review", "pull_request_review_comment", "issue_comment"])

/** The PR author's id, when the payload carries one (`issue.user` for a PR's issue_comment). */
function authorIdOf(user: any): { authorId: string } | Record<string, never> {
  const id = user?.id
  return typeof id === "number" || (typeof id === "string" && id) ? { authorId: String(id) } : {}
}

function actorOf(user: any): Actor | undefined {
  const username = typeof user?.login === "string" ? user.login : ""
  if (!username) return undefined
  return { providerUserId: String(user.id ?? ""), username, ...(isBot(username) && { bot: true as const }) }
}

/** The PR a payload is about, or undefined when it is about a plain issue or carries no PR. */
function refOf(payload: any, host: string): PrRef | undefined {
  const pr = payload.pull_request
  // An issue_comment fires for issues and PRs alike; only a PR's issue carries `pull_request`.
  const issuePr = payload.issue?.pull_request ? payload.issue : undefined
  const url: unknown = pr?.html_url ?? issuePr?.html_url
  const number: unknown = pr?.number ?? issuePr?.number
  const fullName: unknown = payload.repository?.full_name
  if (typeof url !== "string" || typeof number !== "number" || typeof fullName !== "string") return undefined
  return { kind: "github", host, repoPath: fullName.toLowerCase(), number, url }
}

/**
 * Today's per-payload event mapping, as neutral events. Non-posting re-fires give none. A bot's
 * comments, reviews and pushes give none too (`keep`), but its merge, close or reopen still posts
 * (`always`): Renovate automerge or a merge queue changes the PR's state like anyone else.
 */
function eventsOf(eventType: string, payload: any, ref: PrRef): PrEvent[] {
  const pr = payload.pull_request
  const keep = (event: PrEvent): PrEvent[] => (isBot(event.actor.username) ? [] : [event])
  const always = (event: PrEvent): PrEvent[] => [event]

  switch (eventType) {
    case "pull_request_review_comment":
    case "issue_comment": {
      // GitHub re-fires the same type on edit and delete; only a fresh comment announces.
      if (payload.action !== "created") return []
      const actor = actorOf(payload.comment?.user)
      if (!actor) return []
      const path = typeof payload.comment?.path === "string" ? payload.comment.path : undefined
      const body = typeof payload.comment?.body === "string" ? payload.comment.body : ""
      return keep({
        type: "commented",
        ref,
        actor,
        body,
        ...mentionsIn(body),
        url: payload.comment?.html_url ?? ref.url,
        ...(path ? { path } : {}),
        ...authorIdOf(pr?.user ?? payload.issue?.user),
      })
    }
    case "pull_request_review": {
      // Edited and dismissed re-fires carry the same state; only a fresh submission announces.
      if (payload.action !== "submitted") return []
      const actor = actorOf(payload.review?.user)
      if (!actor) return []
      const state = payload.review?.state
      const body = payload.review?.body
      // A bodiless "commented" review is the wrapper GitHub sends alongside inline comments,
      // which post on their own. `typeof`, not `?.trim()`: schema drift must drop, not throw.
      const commentedWithBody = state === "commented" && typeof body === "string" && body.trim() !== ""
      if (state !== "approved" && state !== "changes_requested" && !commentedWithBody) return []
      return keep({
        type: "reviewed",
        ref,
        actor,
        state,
        ...(typeof body === "string" && body ? { body } : {}),
        ...mentionsIn(body),
        ...(payload.review?.html_url ? { url: payload.review.html_url } : {}),
        ...authorIdOf(pr?.user),
      })
    }
    case "pull_request": {
      const byWhoever = actorOf(payload.sender) ?? actorOf(pr?.user)
      if (payload.action === "closed" && pr?.merged) {
        // merged_by is null for a PR merged via the API or by a deleted user; credit the author then.
        const actor = actorOf(pr.merged_by) ?? actorOf(pr.user)
        return actor ? always({ type: "merged", ref, actor }) : []
      }
      if (payload.action === "closed") return byWhoever ? always({ type: "closed", ref, actor: byWhoever }) : []
      if (payload.action === "reopened") return byWhoever ? always({ type: "reopened", ref, actor: byWhoever }) : []
      if (payload.action === "synchronize" && byWhoever) {
        const headSha: string = pr?.head?.sha ?? payload.after ?? ""
        const compareUrl =
          payload.before && payload.after && payload.repository?.html_url
            ? `${payload.repository.html_url}/compare/${payload.before}...${payload.after}`
            : undefined
        return keep({ type: "pushed", ref, actor: byWhoever, headSha, ...(compareUrl ? { compareUrl } : {}) })
      }
      return []
    }
    default:
      return []
  }
}

/**
 * A verified GitHub delivery as neutral events. Unhandled event types, issues that are not PRs,
 * re-fires that never posted, and bot actors all parse to `events: []`. Throws on a body that
 * is not JSON; the worker logs and drops that.
 */
export function parseGithubWebhook(req: RawRequest, host: string): ParsedDelivery {
  const deliveryId = req.headers["x-github-delivery"] ?? ""
  const eventType = req.headers["x-github-event"] ?? ""
  const payload = JSON.parse(req.rawBody.toString("utf8"))
  const providerEventId = getGitHubEventId(payload)

  if (!HANDLED_EVENTS.has(eventType)) return { deliveryId, providerEventId, events: [] }
  const ref = refOf(payload, host)
  if (!ref) return { deliveryId, providerEventId, events: [] }
  return { deliveryId, providerEventId, events: eventsOf(eventType, payload, ref) }
}

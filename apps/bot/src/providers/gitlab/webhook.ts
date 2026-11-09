import { createHash } from "node:crypto"

import { gitlabMentions } from "@/providers/mentions"
import type { Actor, ParsedDelivery, PrEvent, PrRef, RawRequest } from "@/providers/types"
import { constantTimeEqual } from "@/utils/crypto"
import { logger } from "@/utils/logger"

/**
 * GitLab sends the webhook secret back verbatim in `X-Gitlab-Token` — no signature. Compared
 * in constant time; a missing header always fails.
 */
export function verifyGitlabToken(req: RawRequest, secret: string): boolean {
  const token = req.headers["x-gitlab-token"]
  return typeof token === "string" && token !== "" && constantTimeEqual(token, secret)
}

/**
 * Project and group access tokens act as generated users: `project_{id}_bot_{hash}` and
 * `group_{id}_bot_{hash}`. Usernames ending `_bot` or `[bot]` cover service accounts.
 */
const STATE_CHANGES: ReadonlySet<PrEvent["type"]> = new Set(["merged", "closed", "reopened"])

export function isGitlabBot(username: string): boolean {
  return /_bot$|\[bot\]$|^(project|group)_\d+_bot/i.test(username)
}

let warnedMissingUuid = false

/** `X-Gitlab-Event-UUID`, or a hash of the body for an instance that does not send it. */
function deliveryIdOf(req: RawRequest): string {
  const uuid = req.headers["x-gitlab-event-uuid"]
  if (uuid) return uuid
  if (!warnedMissingUuid) {
    warnedMissingUuid = true
    logger.warn("GitLab sent no X-Gitlab-Event-UUID; deduplicating deliveries by body hash instead")
  }
  return createHash("sha256").update(req.rawBody).digest("hex")
}

function actorOf(user: any): Actor | undefined {
  const username = typeof user?.username === "string" ? user.username : ""
  if (!username) return undefined
  return { providerUserId: String(user.id ?? ""), username, ...(isGitlabBot(username) && { bot: true as const }) }
}

function hostOf(url: unknown): string | undefined {
  if (typeof url !== "string") return undefined
  try {
    return new URL(url).host.toLowerCase()
  } catch {
    return undefined
  }
}

/**
 * Approval actions as review states. GitLab sends `approval` or `unapproval` when the MR's overall
 * status stays the same, and `approved` or `unapproved` instead when one person's approval flips it:
 * on an MR that needs one approval, approving sends only `approved`.
 */
const REVIEW_ACTIONS: Record<string, "approved" | "unapproved"> = {
  approval: "approved",
  approved: "approved",
  unapproval: "unapproved",
  unapproved: "unapproved",
}

/**
 * Whether this update is the actor submitting a review that requests changes. GitLab has no action
 * for it: the update's `changes.reviewers` moves the reviewer to `requested_changes`, and the
 * review's text follows as its own note. Deliveries write the change as `{ previous, current }`,
 * GitLab's docs as `[previous, current]`. Asking again while already in that state changes
 * nothing, so it posts nothing. Approvals are left to their own actions.
 */
function requestsChanges(payload: any, actor: Actor): boolean {
  const change = payload.changes?.reviewers
  const [before, after] = Array.isArray(change) ? change : [change?.previous, change?.current]
  const stateOf = (list: unknown) =>
    Array.isArray(list) ? list.find((r: any) => String(r?.id ?? "") === actor.providerUserId)?.state : undefined
  return stateOf(after) === "requested_changes" && stateOf(before) !== "requested_changes"
}

function mergeRequestEvents(payload: any, ref: PrRef, actor: Actor): PrEvent[] {
  const attrs = payload.object_attributes ?? {}
  switch (attrs.action) {
    case "update": {
      if (requestsChanges(payload, actor)) return [{ type: "reviewed", ref, actor, state: "changes_requested" }]
      // Only an update that moved the source branch is a push; title, label and other reviewer
      // edits arrive as `update` too, without `oldrev`.
      if (!attrs.oldrev) return []
      const headSha: string = attrs.last_commit?.id ?? ""
      const webUrl: unknown = payload.project?.web_url
      return [
        {
          type: "pushed",
          ref,
          actor,
          headSha,
          ...(typeof webUrl === "string" && headSha
            ? { compareUrl: `${webUrl}/-/compare/${attrs.oldrev}...${headSha}` }
            : {}),
        },
      ]
    }
    case "merge":
      return [{ type: "merged", ref, actor }]
    case "close":
      return [{ type: "closed", ref, actor }]
    case "reopen":
      return [{ type: "reopened", ref, actor }]
    case "approval":
    case "approved":
    case "unapproval":
    case "unapproved":
      // "Reset approvals on push" fires these with `system: true` on every push; that is the
      // push's side effect, not someone withdrawing a review.
      if (attrs.system === true) return []
      return [{ type: "reviewed", ref, actor, state: REVIEW_ACTIONS[attrs.action]! }]
    default:
      // open and everything else.
      return []
  }
}

function noteEvents(payload: any, ref: PrRef, actor: Actor): PrEvent[] {
  const attrs = payload.object_attributes ?? {}
  if (attrs.system === true) return []
  const path = attrs.type === "DiffNote" ? attrs.position?.new_path : undefined
  const body = typeof attrs.note === "string" ? attrs.note : ""
  const mentioned = gitlabMentions(body)
  return [
    {
      type: "commented",
      ref,
      actor,
      body,
      ...(mentioned.length ? { mentioned } : {}),
      url: typeof attrs.url === "string" ? attrs.url : ref.url,
      ...(typeof path === "string" && path ? { path } : {}),
    },
  ]
}

/** The MR a payload is about, or undefined when it is about anything else. */
function refOf(eventType: string, payload: any, host: string): PrRef | undefined {
  const pathWithNamespace: unknown = payload.project?.path_with_namespace
  const webUrl: unknown = payload.project?.web_url
  if (typeof pathWithNamespace !== "string" || typeof webUrl !== "string") return undefined

  if (eventType === "Merge Request Hook") {
    const iid: unknown = payload.object_attributes?.iid
    const url: unknown = payload.object_attributes?.url
    if (typeof iid !== "number") return undefined
    return {
      kind: "gitlab",
      host,
      repoPath: pathWithNamespace.toLowerCase(),
      number: iid,
      url: typeof url === "string" ? url : `${webUrl}/-/merge_requests/${iid}`,
    }
  }

  if (eventType === "Note Hook" && payload.object_attributes?.noteable_type === "MergeRequest") {
    const iid: unknown = payload.merge_request?.iid
    if (typeof iid !== "number") return undefined
    // A note's `merge_request` carries no `url`; GitLab's MR web URL is derivable from the project's.
    return {
      kind: "gitlab",
      host,
      repoPath: pathWithNamespace.toLowerCase(),
      number: iid,
      url: `${webUrl}/-/merge_requests/${iid}`,
    }
  }

  return undefined
}

/**
 * A verified GitLab delivery as neutral events, per the mapping in spec §7. Anything that is
 * not a merge request or a human note on one, any payload from a host other than `host`, and
 * any bot actor parse to `events: []`. Throws on a body that is not JSON.
 */
export function parseGitlabWebhook(req: RawRequest, host: string): ParsedDelivery {
  const deliveryId = deliveryIdOf(req)
  const eventType = req.headers["x-gitlab-event"] ?? ""
  const payload = JSON.parse(req.rawBody.toString("utf8"))
  const providerEventId = String(payload.object_attributes?.id ?? "unknown")
  const none = { deliveryId, providerEventId, events: [] }

  // One token can be pasted into a webhook on another instance; only this instance's projects count.
  const projectHost = hostOf(payload.project?.web_url)
  if (projectHost && projectHost !== host) {
    logger.info("Ignoring a GitLab webhook from another host", { projectHost, deliveryId })
    return none
  }

  const ref = refOf(eventType, payload, host)
  const actor = actorOf(payload.user)
  if (!ref || !actor) return none

  const events =
    eventType === "Merge Request Hook" ? mergeRequestEvents(payload, ref, actor) : noteEvents(payload, ref, actor)
  // A bot's notes, approvals and pushes are noise, but its merge, close or reopen still changes
  // the MR's state and posts, the same as on GitHub.
  if (isGitlabBot(actor.username)) {
    return { deliveryId, providerEventId, events: events.filter((e) => STATE_CHANGES.has(e.type)) }
  }
  return { deliveryId, providerEventId, events }
}

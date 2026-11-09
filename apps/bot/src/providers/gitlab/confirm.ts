import { type GitlabApiConfig, gitlabGet } from "@/providers/gitlab/api"
import { isGitlabBot } from "@/providers/gitlab/webhook"
import { gitlabMentions } from "@/providers/mentions"
import type { Actor, PrEvent } from "@/providers/types"
import { logger } from "@/utils/logger"

/**
 * GitLab has one webhook secret for every project, and a delivery carries no signature, only the
 * secret itself. Whoever holds it can post any payload: a comment by anyone, on any MR, which
 * mitten would show under that person's linked Slack name and avatar. So before an event on a
 * tracked MR is posted, its facts are read back from the API with mitten's own token, and every
 * link and person in it comes from GitLab's answer, not the payload:
 *
 * - every event: the MR's link is its `web_url`;
 * - a comment: author, body, file path and link come from the note itself; no such note on that
 *   MR, no post;
 * - a merge, close or reopen: GitLab's state history must hold one, by whom it names (the MR has
 *   often moved on by the time the event is read: closed and reopened to rerun a pipeline);
 * - a push: the pushed commit must be on the MR, and the compare link is rebuilt on its project;
 * - an approval or revoke: the person must approve now (or not), or a system note must record
 *   them doing it (a later push may have reset approvals);
 * - a request for changes: the person must be a reviewer whose state is `requested_changes`.
 *
 * Left unconfirmed: who pushed, which no API answers for an MR push.
 *
 * When the token cannot read the MR (no access, expired, revoked; GitLab answers 404 for a project
 * the token cannot see), nothing can be checked, and the event posts as delivered, with a warning:
 * an attacker cannot make mitten's token fail, and the setup guide's promise that tracking outlives
 * an expired token holds. Any other failure throws, so Bull retries the delivery.
 */
export async function confirmGitlabEvent(cfg: GitlabApiConfig, event: PrEvent): Promise<PrEvent | null> {
  const mrPath = `/projects/${encodeURIComponent(event.ref.repoPath)}/merge_requests/${event.ref.number}`

  const read = async (path: string): Promise<any | undefined> => {
    const res = await gitlabGet(cfg, path)
    if (res.status === 401 || res.status === 403) return undefined
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`GitLab confirmation read failed: ${res.status}`)
    return res.json()
  }
  const unchecked = () => {
    logger.warn("GitLab token cannot read the MR; posting the event unconfirmed", {
      prUrl: event.ref.url,
      eventType: event.type,
    })
    return event
  }
  const refuted = (why: string) => {
    logger.warn("Dropped a GitLab event the API contradicts", { prUrl: event.ref.url, eventType: event.type, why })
    return null
  }

  // GitLab answers 404 for a project the token cannot see, so a missing MR proves nothing either.
  const mr = await read(mrPath)
  if (!mr) return unchecked()
  if (typeof mr.web_url !== "string") return refuted("merge request has no web_url")
  const mrUrl: string = mr.web_url
  const ref = { ...event.ref, url: mrUrl }

  switch (event.type) {
    case "commented": {
      const noteId = /#note_(\d+)$/.exec(event.url)?.[1]
      if (!noteId) return refuted("no note id in the url")
      const note = await read(`${mrPath}/notes/${noteId}`)
      if (note === undefined) return unchecked()
      if (note === null || note.system === true) return refuted("no such note on the merge request")
      const actor = actorOf(note.author)
      if (!actor) return refuted("note has no author")
      const body = typeof note.body === "string" ? note.body : ""
      const mentioned = gitlabMentions(body)
      const path = note.type === "DiffNote" ? note.position?.new_path : undefined
      const { mentioned: _m, path: _p, ...rest } = event
      return {
        ...rest,
        ref,
        actor,
        body,
        url: `${mrUrl}#note_${noteId}`,
        ...(typeof path === "string" && path ? { path } : {}),
        ...(mentioned.length ? { mentioned } : {}),
      }
    }
    case "merged":
    case "closed":
    case "reopened": {
      const states = await read(`${mrPath}/resource_state_events?per_page=100`)
      if (states === undefined) return unchecked()
      const happened = (Array.isArray(states) ? states : []).filter((s: any) => s?.state === event.type).pop()
      if (!happened) return refuted(`no ${event.type} in the state history`)
      return { ...event, ref, actor: actorOf(happened.user) ?? event.actor }
    }
    case "pushed": {
      if (!event.headSha) return refuted("no pushed commit")
      if (mr.sha !== event.headSha) {
        const commits = await read(`${mrPath}/commits?per_page=100`)
        if (commits === undefined) return unchecked()
        const known = Array.isArray(commits) && commits.some((c: any) => c?.id === event.headSha)
        if (!known) return refuted("pushed commit is not on the merge request")
      }
      const range = /\/-\/compare\/([0-9a-f]{7,64}\.\.\.[0-9a-f]{7,64})$/.exec(event.compareUrl ?? "")?.[1]
      const projectUrl = mrUrl.replace(/\/-\/merge_requests\/\d+$/, "")
      const { compareUrl: _c, ...rest } = event
      return { ...rest, ref, ...(range ? { compareUrl: `${projectUrl}/-/compare/${range}` } : {}) }
    }
    case "reviewed": {
      if (event.state === "changes_requested") {
        const reviewers = await read(`${mrPath}/reviewers`)
        if (reviewers === undefined) return unchecked()
        const reviewer = (Array.isArray(reviewers) ? reviewers : []).find(
          (r: any) => String(r?.user?.id ?? "") === event.actor.providerUserId
        )
        if (reviewer?.state !== "requested_changes") return refuted("the actor is not requesting changes")
        return { ...event, ref, actor: actorOf(reviewer.user) ?? event.actor }
      }
      const approvals = await read(`${mrPath}/approvals`)
      if (approvals === undefined) return unchecked()
      const approvers: any[] = Array.isArray(approvals?.approved_by) ? approvals.approved_by : []
      const approver = approvers.find((a) => String(a?.user?.id ?? "") === event.actor.providerUserId)
      if (event.state === "approved" && approver) {
        return { ...event, ref, actor: actorOf(approver.user) ?? event.actor }
      }
      // Not approving now proves no revoke, and approving now does not disprove an earlier one:
      // only the system note says who did what.
      const verb = event.state === "approved" ? /^approved this merge request/ : /^unapproved this merge request/
      const notes = await read(`${mrPath}/notes?sort=desc&order_by=created_at&per_page=100`)
      if (notes === undefined) return unchecked()
      const recorded = (Array.isArray(notes) ? notes : []).find(
        (n: any) =>
          n?.system === true &&
          String(n?.author?.id ?? "") === event.actor.providerUserId &&
          typeof n.body === "string" &&
          verb.test(n.body)
      )
      if (!recorded) return refuted(`no ${event.state} by the actor`)
      return { ...event, ref, actor: actorOf(recorded.author) ?? event.actor }
    }
  }
}

function actorOf(user: any): Actor | undefined {
  const username = typeof user?.username === "string" ? user.username : ""
  if (!username) return undefined
  return { providerUserId: String(user.id ?? ""), username, ...(isGitlabBot(username) && { bot: true as const }) }
}

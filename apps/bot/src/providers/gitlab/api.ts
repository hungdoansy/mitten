import type { PrRef, PrSnapshot } from "@/providers/types"

/** Long enough for a slow self-managed instance, short enough not to stall a Slack reply. */
const TIMEOUT_MS = 10_000

export interface GitlabApiConfig {
  baseUrl: string
  token: string
}

/** `GET {base}/api/v4{path}` with the group access token. Throws on a network error or timeout. */
export async function gitlabGet(cfg: GitlabApiConfig, path: string): Promise<Response> {
  return fetch(`${cfg.baseUrl}/api/v4${path}`, {
    headers: { "PRIVATE-TOKEN": cfg.token, Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
}

const STATES: Record<string, PrSnapshot["state"]> = {
  opened: "open",
  merged: "merged",
  closed: "closed",
  locked: "closed",
}

/**
 * An MR's current title and state. `null` when the token cannot see it (404/403); any other
 * failure throws, for the caller to decide.
 */
export async function getMergeRequest(cfg: GitlabApiConfig, ref: PrRef): Promise<PrSnapshot | null> {
  const res = await gitlabGet(cfg, `/projects/${encodeURIComponent(ref.repoPath)}/merge_requests/${ref.number}`)
  if (res.status === 404 || res.status === 403) return null
  if (!res.ok) throw new Error(`GitLab MR lookup failed: ${res.status}`)

  const mr = (await res.json()) as any
  return {
    ref,
    title: typeof mr.title === "string" ? mr.title : "",
    state: STATES[mr.state] ?? "open",
    draft: mr.draft === true,
    author: { providerUserId: String(mr.author?.id ?? ""), username: mr.author?.username ?? "" },
  }
}

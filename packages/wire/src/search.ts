/**
 * What an admin typed into the Pull requests search box: one pull request (a URL or
 * `owner/repo#12`), a bare number, or free text matched against repository, channel and
 * who tracked it.
 */
export type PrQuery =
  | { kind: "pr"; repoPath: string; number: number }
  | { kind: "number"; number: number }
  | { kind: "text"; text: string }

/** Longer than any repository path or channel name; anything past it is a paste gone wrong. */
export const MAX_QUERY_LENGTH = 200

/** `pr_trackings.number` is a Postgres `integer`; a larger number would fail the query. */
const MAX_PR_NUMBER = 2_147_483_647

// GitHub `/owner/repo/pull/12`, GitLab `/group/sub/project/-/merge_requests/12`.
const PR_URL = /^https?:\/\/[^/]+\/(.+?)\/(?:-\/)?(?:pull|merge_requests)\/(\d+)(?:[/?#].*)?$/i
// `owner/repo#12` or `group/project!12`, as the console and Slack posts write them.
const PR_REF = /^([\w.-]+(?:\/[\w.-]+)+)[#!](\d+)$/
const PR_NUMBER = /^[#!]?(\d+)$/

function prNumber(digits: string): number | null {
  const n = Number(digits)
  return Number.isSafeInteger(n) && n > 0 && n <= MAX_PR_NUMBER ? n : null
}

/** Reads `?q=`. Repository paths come back lowercase, as the bot stores them. */
export function parsePrQuery(raw: string | string[] | undefined): PrQuery | null {
  if (typeof raw !== "string") return null
  const q = raw.trim().slice(0, MAX_QUERY_LENGTH)
  if (!q) return null

  const [, repoPath, prDigits] = PR_URL.exec(q) ?? PR_REF.exec(q) ?? []
  const prNum = prDigits && prNumber(prDigits)
  if (repoPath && prNum) return { kind: "pr", repoPath: repoPath.toLowerCase(), number: prNum }

  const [, digits] = PR_NUMBER.exec(q) ?? []
  const number = digits && prNumber(digits)
  if (number) return { kind: "number", number }

  return { kind: "text", text: q }
}

/** Reads a free-text `?q=` on the other pages: trimmed and capped, or null when empty. */
export function parseQuery(raw: string | string[] | undefined): string | null {
  if (typeof raw !== "string") return null
  const q = raw.trim().slice(0, MAX_QUERY_LENGTH)
  return q || null
}

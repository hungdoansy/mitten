import type { PrRef } from "@/providers/types"

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/**
 * Every merge-request link on `host` (http or https — self-managed instances vary) in a Slack message:
 * `https://{host}/{group}/…/{project}/-/merge_requests/{iid}`, optionally followed by `/diffs`,
 * `/commits`, `?…` or `#…`. The path has two or more segments — GitLab groups nest. Raw Slack
 * text wraps links as `<url|label>`, so a link may end at `|` or `>` as well as whitespace.
 *
 * Host and path match case-insensitively and `repoPath` is lowercased, so two spellings of one
 * MR are one identity. `url` keeps the pasted casing, without the trailing segment.
 */
export function matchGitlabMrUrls(text: string, host: string): PrRef[] {
  const segment = "[A-Za-z0-9_.-]+"
  const pattern = new RegExp(
    `https?://${escapeRegExp(host)}/((?:${segment}/)+${segment})/-/merge_requests/(\\d+)(?![\\w])`,
    "gi"
  )
  return [...text.matchAll(pattern)].map((match) => ({
    kind: "gitlab",
    host: host.toLowerCase(),
    repoPath: match[1]!.toLowerCase(),
    number: Number(match[2]),
    url: match[0],
  }))
}

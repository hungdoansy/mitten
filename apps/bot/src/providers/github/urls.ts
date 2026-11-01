import type { PrRef } from "@/providers/types"

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/**
 * Every pull-request link on `host` in a Slack message: `https://{host}/{owner}/{repo}/pull/{n}`,
 * optionally followed by `/files`, `/commits`, `?…` or `#…`. Raw Slack text wraps links as
 * `<url|label>`, so a link may end at `|` or `>` as well as at whitespace.
 *
 * Host and path match case-insensitively — GitHub redirects any casing — and `repoPath` is
 * lowercased so two spellings of one PR are one identity. `url` keeps the casing as pasted,
 * without the trailing segment.
 */
export function matchGithubPrUrls(text: string, host: string): PrRef[] {
  const pattern = new RegExp(
    `https?://${escapeRegExp(host)}/([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+)/pull/(\\d+)(?![\\w])`,
    "gi"
  )
  return [...text.matchAll(pattern)].map((match) => ({
    kind: "github",
    host: host.toLowerCase(),
    repoPath: `${match[1]}/${match[2]}`.toLowerCase(),
    number: Number(match[3]),
    url: match[0],
  }))
}

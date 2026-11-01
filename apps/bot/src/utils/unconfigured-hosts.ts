/** Anything shaped like a GitHub PR or GitLab MR link, on any host. Raw Slack text ends links at `|` or `>`. */
const PR_LIKE_URL = /https?:\/\/([^/\s|>]+)\/[^\s|>]*\/(?:pull|-\/merge_requests)\/\d+/gi

/**
 * Hosts in `text` that carry PR/MR-looking links but have no enabled adapter, each once, in
 * order of appearance. Lets a paste from an unconfigured GitLab say why nothing happened,
 * instead of being silently ignored.
 */
export function findUnconfiguredPrHosts(text: string, enabledHosts: readonly string[]): string[] {
  const enabled = new Set(enabledHosts.map((host) => host.toLowerCase()))
  const hosts = [...text.matchAll(PR_LIKE_URL)].map((match) => match[1]!.toLowerCase())
  return [...new Set(hosts)].filter((host) => !enabled.has(host))
}

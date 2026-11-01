/**
 * Which usernames a comment @-mentions, by each host's own rules, so mitten tags in Slack exactly
 * the people the host would notify. Adapters call this; the core only sees the resulting names.
 *
 * Code never mentions anyone on either host, so fenced blocks, inline code and HTML comments are
 * blanked before matching.
 */

/** A body with its code and HTML comments blanked, so nothing inside them reads as a mention. */
function prose(body: string): string {
  return body
    .replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^\1[ \t]*$|(?![\s\S]))/gm, "")
    .replace(/(`+)[^`]*?\1/g, "")
    .replace(/<!--[\s\S]*?(?:-->|(?![\s\S]))/g, "")
}

/**
 * GitHub: 1–39 letters, digits and single inner hyphens. Not after a word character (`a@b.com`
 * is an email), and not followed by `/`, which makes it a team (`@org/team`).
 */
const GITHUB_MENTION = /(?<![A-Za-z0-9_`])@([A-Za-z0-9](?:-?[A-Za-z0-9]){0,38})(?![A-Za-z0-9_/-])/g

/**
 * GitLab: letters, digits, `_`, `.` and `-`, not starting with `.` or `-` and not ending with `.`
 * (so `thanks @alice.` mentions `alice`). A `/` after it makes it a group path, not a user.
 */
const GITLAB_MENTION = /(?<![A-Za-z0-9_`])@([A-Za-z0-9_](?:[A-Za-z0-9_.-]*[A-Za-z0-9_-])?)(?![A-Za-z0-9_/-])/g

/** At most this many names per comment are looked up; a longer roll call is a list, not a ping. */
const MAX_MENTIONS = 20

function collect(body: string, pattern: RegExp): string[] {
  const names = new Map<string, string>()
  for (const match of prose(body).matchAll(pattern)) {
    const name = match[1]
    if (name && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name)
    if (names.size === MAX_MENTIONS) break
  }
  return [...names.values()]
}

export function githubMentions(body: string): string[] {
  return collect(body, GITHUB_MENTION)
}

export function gitlabMentions(body: string): string[] {
  return collect(body, GITLAB_MENTION)
}

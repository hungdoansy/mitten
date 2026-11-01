/**
 * Deep links into Slack for a tracked PR's thread or channel. Built here rather than by the
 * bot because only the console knows the workspace id it signs people into.
 */

/**
 * Build a Slack deep link to the thread a tracked PR posts into.
 *
 * Uses the `app.slack.com/client/{team}/{channel}` form rather than
 * `{subdomain}.slack.com/archives/…`, because what this deployment knows is the
 * workspace **id** (`T…`, SLACK_TEAM_ID), not the subdomain. The archives form cannot
 * be built from an id.
 *
 * Returns null rather than a broken link when the workspace id is unset (an unset id
 * makes the console refuse every sign-in), since a link built from an empty segment
 * would 404 into Slack rather than say nothing is known.
 */
export function threadPermalink(params: {
  workspaceId: string
  channelId: string
  threadTs: string | null
}): string | null {
  const { workspaceId, channelId, threadTs } = params
  if (!workspaceId || !channelId || !threadTs) return null
  return `https://app.slack.com/client/${workspaceId}/${channelId}/thread/${channelId}-${threadTs}`
}

/** The channel itself, for a tracked PR whose updates post at top level rather than in a thread. */
export function channelPermalink(params: { workspaceId: string; channelId: string }): string | null {
  const { workspaceId, channelId } = params
  if (!workspaceId || !channelId) return null
  return `https://app.slack.com/client/${workspaceId}/${channelId}`
}

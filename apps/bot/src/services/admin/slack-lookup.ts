import { config } from "@/config"

/**
 * Slack names for the ids the database stores: channels (`conversations.info`) and people
 * (`users.info`), with the bot token. Plain `fetch` rather than the Bolt client, so a lookup on an
 * admin page never queues behind the bot's own rate-limited sends.
 */

export interface ChannelNameLookup {
  /** Only the ids Slack answered for. Anything else renders as its raw id. */
  names: Map<string, string>
  /**
   * True when Slack itself could not answer — a network failure, a rate limit, a
   * missing scope, a bad token.
   *
   * Distinct from an id simply being unknown. `channel_not_found` is a real answer:
   * that channel is gone, and no retry changes it. Collapsing the two would either
   * cry outage every time an archived channel appears in the list, or stay silent
   * through a genuine outage — and the page looks identical either way, a column of
   * raw ids, which is exactly why the caller has to be told which one happened.
   */
  unavailable: boolean
}

/**
 * Resolve channel ids to names.
 *
 * **Never throws and never rejects a whole page.** An unresolved id is simply absent
 * from `names` and the caller renders the raw id. A page of thread mappings is still
 * useful with one unresolved channel on it; an exception here would take down the
 * screen over a channel the admin may not even care about.
 *
 * Ids are deduplicated before the fan-out, so a page listing forty PRs in three
 * channels makes three calls, not forty.
 */
export async function resolveChannelNames(
  channelIds: readonly string[],
  fetchImpl: typeof fetch = fetch
): Promise<ChannelNameLookup> {
  const unique = [...new Set(channelIds.filter(Boolean))]
  const names = new Map<string, string>()
  let failures = 0

  await Promise.all(
    unique.map(async (id) => {
      try {
        const res = await fetchImpl(`https://slack.com/api/conversations.info?channel=${encodeURIComponent(id)}`, {
          headers: { authorization: `Bearer ${config.slack.botToken}` },
        })
        const body = (await res.json()) as { ok?: boolean; error?: string; channel?: { name?: string } }

        if (body.ok && body.channel?.name) {
          names.set(id, body.channel.name)
          return
        }
        // A channel that is gone is an answer, not a failure.
        if (body.error !== "channel_not_found") failures++
      } catch {
        failures++
      }
    })
  )

  return { names, unavailable: failures > 0 }
}

export interface SlackUser {
  name: string
  avatarUrl: string | null
}

export interface UserLookup {
  /** Keyed by user id; not `users`, which the manifest test would read as a `users.get` API call. */
  byId: Map<string, SlackUser>
  /** Slack itself could not answer, as opposed to a user simply being gone. */
  unavailable: boolean
}

/**
 * Resolve Slack user ids to display names with the bot token (`users:read`). Like
 * `resolveChannelNames`: never throws, deduplicates, and an unresolved id is simply absent so
 * the caller shows the raw id.
 */
export async function resolveUsers(userIds: readonly string[], fetchImpl: typeof fetch = fetch): Promise<UserLookup> {
  const unique = [...new Set(userIds.filter(Boolean))]
  const users = new Map<string, SlackUser>()
  let failures = 0

  await Promise.all(
    unique.map(async (id) => {
      try {
        const res = await fetchImpl(`https://slack.com/api/users.info?user=${encodeURIComponent(id)}`, {
          headers: { authorization: `Bearer ${config.slack.botToken}` },
        })
        const body = (await res.json()) as {
          ok?: boolean
          error?: string
          user?: { name?: string; real_name?: string; profile?: { display_name?: string; image_48?: string } }
        }
        if (body.ok && body.user) {
          const { user } = body
          users.set(id, {
            name: user.profile?.display_name || user.real_name || user.name || id,
            avatarUrl: user.profile?.image_48 ?? null,
          })
          return
        }
        if (body.error !== "user_not_found") failures++
      } catch {
        failures++
      }
    })
  )

  return { byId: users, unavailable: failures > 0 }
}

/**
 * The ids among `userIds` whose Slack name contains `text`, in any case. Searching by name means
 * asking Slack, since only ids are stored; the caller passes the few distinct ids it has, at most
 * `MAX_NAME_LOOKUPS`, so one search is a bounded number of calls.
 */
export async function usersNamed(
  userIds: readonly string[],
  text: string,
  fetchImpl: typeof fetch = fetch
): Promise<string[]> {
  const needle = text.trim().replace(/^@/, "").toLowerCase()
  if (!needle) return []
  const { byId: users } = await resolveUsers(userIds.slice(0, MAX_NAME_LOOKUPS), fetchImpl)
  return [...users].filter(([, user]) => user.name.toLowerCase().includes(needle)).map(([id]) => id)
}

/** Distinct Slack users a name search asks about; a workspace past this many is searched by id. */
export const MAX_NAME_LOOKUPS = 200

import { ACTIONS, REACTIONS, HOME_MAY_NOT_TRACK_TEXT, HOME_MAY_TRACK_TEXT, PAUSED_TEXT, REPLY_EMOJI } from "@/constants"
import { type ProviderKind, providerName } from "@/providers/types"
import { helpLines } from "@/services/slack/commands"
import { escapeMrkdwn } from "@/utils/slack"

/**
 * The App Home tab is Slack's canonical "what is this bot?" page — the one
 * surface a newcomer reaches without knowing any command.
 *
 * The blocks are built by pure functions so the content is testable without a
 * Slack client. Account link state sits *below* the overview: it is
 * per-user housekeeping, not what the bot is for.
 */

/** One provider's row on the home tab. */
export interface AccountRow {
  provider: ProviderKind
  linkable: boolean
  link: { username: string; createdAt: Date } | null
}

function section(text: string) {
  return { type: "section", text: { type: "mrkdwn", text } }
}

/**
 * The overview every user sees, connected or not.
 *
 * The command list is rendered from the dispatcher's verb table rather than
 * written out here, so a verb added later cannot silently go undocumented on
 * the one page people visit to find out what exists.
 */
export function getOverviewBlocks() {
  return [
    section(
      [
        `*mitten* ${REPLY_EMOJI.MITTEN}`,
        "",
        "mitten syncs pull requests into Slack threads. Every push, review, comment, merge, close and reopen on a tracked PR is posted into the thread under the message that shared it.",
      ].join("\n")
    ),
    { type: "divider" },
    section(
      `*Track a PR*: post a PR link with the word "review" in any channel mitten is in, react to the message with \`:${REACTIONS.TRACK}:\`, or use the *Track PRs* message shortcut.`
    ),
    section(["*Commands* (also work as `@mitten <command>`)", ...helpLines()].join("\n")),
    { type: "divider" },
  ]
}

function button(text: string, actionId: string, provider: ProviderKind, style: "primary" | "danger") {
  return { type: "button", text: { type: "plain_text", text }, action_id: actionId, value: provider, style }
}

/** One line per enabled provider: linked (with an unlink button), linkable, or not linkable here. */
export function getAccountBlocks(rows: AccountRow[]) {
  return rows.flatMap((row) => {
    const name = providerName(row.provider)
    if (row.link) {
      const since = row.link.createdAt.toLocaleDateString("en-GB", { timeZone: "Asia/Ho_Chi_Minh" })
      return [
        section(`*${name}*: linked as @${escapeMrkdwn(row.link.username)} (since ${since})`),
        { type: "actions", elements: [button(`Unlink ${name}`, ACTIONS.UNLINK_ACCOUNT, row.provider, "danger")] },
      ]
    }
    if (!row.linkable) return [section(`*${name}*: linking isn't configured here`)]
    return [
      section(`*${name}*: not linked. Link it so mitten @-mentions you when someone reviews or comments on your PRs.`),
      {
        type: "actions",
        elements: [button(`Link ${name} ${REPLY_EMOJI.LINK}`, ACTIONS.LINK_ACCOUNT, row.provider, "primary")],
      },
    ]
  })
}

/**
 * `paused`: an admin paused mitten from the console; the tab says so above everything else.
 * `mayTrack`: whether this person may track PRs, said in one line under it; null leaves the line
 * out, when Slack could not say.
 */
export function getHomeBlocks(rows: AccountRow[], paused = false, mayTrack: boolean | null = null) {
  return [
    ...(paused ? [section(PAUSED_TEXT), { type: "divider" as const }] : []),
    ...(mayTrack === null
      ? []
      : [
          {
            type: "context",
            elements: [{ type: "mrkdwn", text: mayTrack ? HOME_MAY_TRACK_TEXT : HOME_MAY_NOT_TRACK_TEXT }],
          },
        ]),
    ...getOverviewBlocks(),
    section("*Your accounts*"),
    ...getAccountBlocks(rows),
  ]
}

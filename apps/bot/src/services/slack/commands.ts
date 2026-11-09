import type { WebClient } from "@slack/web-api"

import { CHANNEL_OFF_UNTRACK_TEXT, COMMANDS, REACTIONS, PERSON_OFF_UNTRACK_TEXT, REPLY_EMOJI } from "@/constants"
import { prismaClient } from "@/database/prisma"
import { enabledAdapters } from "@/providers/registry"
import { parseProvider, providerName } from "@/providers/types"
import { untrackLimit } from "@/services/access"
import { noteUser, recordActivity } from "@/services/slack-users"
import { linkableProviders, linkedAccounts, startLink, unlink } from "@/services/linking"
import { untrack } from "@/services/slack/untrack"
import { logger } from "@/utils/logger"

/**
 * One parser and one verb table behind both `/mitten <verb>` and
 * `@mitten <verb>`. The two entry points only differ in how they deliver the
 * reply; everything a verb does lives here.
 */
export type Invocation = {
  source: "slash" | "mention"
  slackUserId: string
  channelId: string
  /** Set when `@mitten` is used inside a thread. */
  threadTs?: string
  /** Tokens after the command or the bot mention. */
  args: string[]
}

/** Always delivered ephemerally to the invoker. */
export type CommandReply = { text: string }

type Verb = {
  name: string
  usage: string
  summary: string
  run: (inv: Invocation, client: WebClient) => Promise<CommandReply>
}

const prCount = (count: number) => `${count} PR${count === 1 ? "" : "s"}`

const UNTRACK_OUTSIDE_THREAD =
  "Run `untrack` inside the thread of a tracked PR. `@mitten untrack` there stops tracking every PR in that thread. You can also use the *Untrack PRs* message shortcut on the message itself."

/**
 * Why `link`/`unlink` cannot act on what was typed. A provider this deployment runs but cannot
 * link says so plainly; anything else lists what can be linked.
 */
function cannotLink(verb: string, typed: string | undefined): CommandReply {
  const provider = parseProvider(typed)
  if (provider && !linkableProviders().includes(provider)) {
    return { text: `Linking isn't configured for ${providerName(provider)} here.` }
  }
  const options = linkableProviders().map((p) => `\`${verb} ${p}\``)
  if (options.length === 0) return { text: "Account linking isn't configured on this workspace." }
  return {
    text: typed
      ? `I can't ${verb} \`${typed}\`. Try ${options.join(", ")}.`
      : `Which provider? Try ${options.join(", ")}.`,
  }
}

async function runStatus(inv: Invocation, client: WebClient): Promise<CommandReply> {
  let membership: string
  try {
    const info = await client.conversations.info({ channel: inv.channelId })
    membership = info.channel?.is_member
      ? `${REPLY_EMOJI.DONE} mitten is in this channel`
      : `${REPLY_EMOJI.WARNING} mitten is not in this channel. Invite it to track PR links posted here`
  } catch (error) {
    logger.warn("Could not read channel membership for status", { error, channelId: inv.channelId })
    membership = `${REPLY_EMOJI.UNKNOWN} Could not check whether mitten is in this channel`
  }

  const trackedCount = await prismaClient.pRTracking.count({
    where: { channelId: inv.channelId, trackingStatus: "TRACKING" },
  })
  const providers = enabledAdapters().map((adapter) => adapter.kind)
  const links = await linkedAccounts(inv.slackUserId)
  const linkable = new Set(linkableProviders())
  const accountLines = providers.map((provider) => {
    const name = providerName(provider)
    const link = links.get(provider)
    if (link) return `• Your ${name} account: linked as @${link.username}`
    return linkable.has(provider)
      ? `• Your ${name} account: not linked (run \`link ${provider}\`)`
      : `• Your ${name} account: linking isn't configured here`
  })

  return {
    text: [
      "*mitten in this channel*",
      membership,
      `• Tracked PRs here: ${trackedCount}`,
      `• Providers enabled: ${providers.map(providerName).join(", ") || "none"}`,
      ...accountLines,
    ].join("\n"),
  }
}

async function runUntrack(inv: Invocation, client: WebClient): Promise<CommandReply> {
  if (!inv.threadTs) return { text: UNTRACK_OUTSIDE_THREAD }
  const { why, ...limit } = await untrackLimit(client, inv.channelId, inv.slackUserId)
  const count = await untrack(
    { channelId: inv.channelId, threadTs: inv.threadTs, ...limit },
    { slackUserId: inv.slackUserId, source: "slack" }
  )
  if (count === 0 && why) return { text: why === "channel_off" ? CHANNEL_OFF_UNTRACK_TEXT : PERSON_OFF_UNTRACK_TEXT }
  if (count === 0) return { text: "No PR is being tracked in this thread." }
  await recordActivity(inv.slackUserId, "UNTRACKED", { channelId: inv.channelId, detail: prCount(count) })
  return { text: `Stopped tracking ${prCount(count)} in this thread.` }
}

async function runLink(inv: Invocation): Promise<CommandReply> {
  const provider = parseProvider(inv.args[1])
  const url = provider ? await startLink(provider, inv.slackUserId) : null
  if (!provider || !url) return cannotLink("link", inv.args[1])
  return { text: `<${url}|${REPLY_EMOJI.LINK} Connect your ${providerName(provider)} account>` }
}

async function runUnlink(inv: Invocation): Promise<CommandReply> {
  const provider = parseProvider(inv.args[1])
  if (!provider || !linkableProviders().includes(provider)) return cannotLink("unlink", inv.args[1])
  const name = providerName(provider)
  const result = await unlink(provider, inv.slackUserId)
  if (result === "failed")
    return { text: `${REPLY_EMOJI.FAILED} Failed to disconnect your ${name} account. Please try again.` }
  return { text: `Your ${name} account is disconnected.` }
}

export const VERBS: readonly Verb[] = [
  { name: "help", usage: "help", summary: "This list", run: async () => ({ text: helpText() }) },
  {
    name: "status",
    usage: "status",
    summary: "What mitten does in this channel, and your account links",
    run: runStatus,
  },
  {
    name: "untrack",
    usage: "untrack",
    summary: "Inside a tracked thread: stop tracking its PRs",
    run: runUntrack,
  },
  { name: "link", usage: "link <provider>", summary: "Link your GitHub or GitLab account", run: runLink },
  { name: "unlink", usage: "unlink <provider>", summary: "Unlink your GitHub or GitLab account", run: runUnlink },
]

/** One line per verb, generated from the table so a verb cannot go undocumented. */
export function helpLines(): string[] {
  return VERBS.map((v) => `• \`${COMMANDS.MITTEN} ${v.usage}\`: ${v.summary}`)
}

export function helpText(): string {
  return [
    `*mitten* syncs pull requests into Slack threads. Post a PR link with the word "review" in a channel mitten is in, react with \`:${REACTIONS.TRACK}:\`, or use the *Track PRs* shortcut.`,
    "",
    "*Commands* (also work as `@mitten <command>`):",
    ...helpLines(),
  ].join("\n")
}

/**
 * Strip a leading `<@BOTID>` mention (when the bot id is known) and split the
 * rest on whitespace. Pure, so both entry points parse identically.
 */
export function parseInvocationText(text: string, botUserId?: string | null): string[] {
  let rest = text.trim()
  if (botUserId) {
    const mention = `<@${botUserId}>`
    while (rest.startsWith(mention)) rest = rest.slice(mention.length).trim()
  }
  return rest.split(/\s+/).filter(Boolean)
}

/**
 * Run the verb named by `inv.args[0]`. No verb or an unknown one answers with
 * help. Throws on a database or Slack failure; the entry point owns the error reply.
 */
export async function dispatch(inv: Invocation, client: WebClient): Promise<CommandReply> {
  const name = inv.args[0]?.toLowerCase()
  const verb = VERBS.find((v) => v.name === name)
  // Untrack records what it stopped instead; the rest show on the person's console page as run.
  if (verb?.name !== "untrack") {
    void noteUser(client, inv.slackUserId, "COMMAND", { channelId: inv.channelId, detail: verb?.name ?? "help" })
  }
  if (!verb) return { text: helpText() }
  return verb.run(inv, client)
}

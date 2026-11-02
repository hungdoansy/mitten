import { enabledAdapters } from "@/providers/registry"
import { peekMayTrack } from "@/services/access"
import { linkableProviders, linkedAccounts } from "@/services/linking"
import { pauseService } from "@/services/pause"
import { type AccountRow, getHomeBlocks } from "@/services/slack/app-home"
import { slackSender } from "@/services/slack/sender"

/** The home tab rows for one user: every enabled provider, with their link on it if any. */
export async function accountRowsFor(slackUserId: string): Promise<AccountRow[]> {
  const links = await linkedAccounts(slackUserId)
  const linkable = new Set(linkableProviders())
  return enabledAdapters().map((adapter) => {
    const link = links.get(adapter.kind)
    return {
      provider: adapter.kind,
      linkable: linkable.has(adapter.kind),
      link: link ? { username: link.username, createdAt: link.createdAt } : null,
    }
  })
}

/** Render and publish a user's home tab. Throws on a Slack or database failure. */
export async function publishHome(slackUserId: string): Promise<void> {
  const [rows, paused, mayTrack] = await Promise.all([
    accountRowsFor(slackUserId),
    pauseService.isPaused(),
    peekMayTrack(slackSender.getClient(), slackUserId),
  ])
  await slackSender.publishHome(slackUserId, { type: "home", blocks: getHomeBlocks(rows, paused, mayTrack) })
}

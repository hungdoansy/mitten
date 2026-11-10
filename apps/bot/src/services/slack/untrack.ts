import { enqueueNotice } from "@/services/outbox"
import { untrackedKey } from "@/services/outbox/keys"
import { NOTICE_KIND, type UntrackActor } from "@/services/outbox/types"
import { providerKind } from "@/providers/types"
import { type UntrackScope, stopTrackings, trackingWhere } from "@/services/trackings"
import { logger } from "@/utils/logger"

export type { UntrackActor, UntrackScope }

/**
 * Stop tracking every PR in `scope`, invalidate the cache, and queue a public confirmation in each
 * thread the stopped trackings posted to. The one way to untrack: the Untrack shortcut, the
 * `untrack` command and the console's Stop button all call it, so all three stop and confirm the
 * same way.
 *
 * The stop happens now and the count comes straight back; the confirmations go through each
 * channel's outbox, paced and in order with the thread's other posts, and are dropped while the
 * bot is paused. Returns how many trackings were stopped; 0 means nothing was tracked there and
 * nothing is queued. A confirmation that cannot be queued is logged and left: the trackings are
 * stopped either way. Throws only when the stop itself fails.
 */
export async function untrack(scope: UntrackScope, actor: UntrackActor): Promise<number> {
  const { trackedPRs, uniqueRefs } = await stopTrackings(trackingWhere(scope))
  if (trackedPRs.length === 0) return 0

  const threads = new Map<string, { channelId: string; threadTs: string | null; prs: typeof trackedPRs }>()
  for (const pr of trackedPRs) {
    const threadTs = pr.threadTs ?? pr.messageTs
    const key = `${pr.channelId}|${threadTs}`
    const thread = threads.get(key) ?? { channelId: pr.channelId, threadTs, prs: [] }
    thread.prs.push(pr)
    threads.set(key, thread)
  }

  const at = Date.now()
  for (const { channelId, threadTs, prs } of threads.values()) {
    try {
      await enqueueNotice({
        key: untrackedKey(
          channelId,
          threadTs ?? "",
          prs.map((pr) => pr.id),
          at
        ),
        channelId,
        ...(threadTs && { threadTs }),
        notice: {
          kind: NOTICE_KIND.UNTRACKED,
          prs: prs.map(({ provider, url, repoPath, number }) => ({
            kind: providerKind(provider),
            url,
            repoPath,
            number,
          })),
          actor,
        },
      })
    } catch (error) {
      logger.warn("Could not queue an untrack confirmation", { error, channelId, threadTs })
    }
  }

  logger.info("Untracked PRs", {
    userId: actor.slackUserId,
    untrackSource: actor.source,
    prCount: trackedPRs.length,
    prUrls: uniqueRefs.map((ref) => ref.url),
  })
  return trackedPRs.length
}

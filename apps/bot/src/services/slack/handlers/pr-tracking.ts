import type { App } from "@slack/bolt"
import type { ConversationsInfoResponse, WebClient } from "@slack/web-api"

import {
  REACTIONS,
  ACCESS_UNKNOWN_TEXT,
  CHANNEL_OFF_UNTRACK_TEXT,
  MAX_TRACKED_PER_MESSAGE,
  PERSON_OFF_UNTRACK_TEXT,
  SHORTCUTS,
  REPLY_EMOJI,
} from "@/constants"
import { prismaClient } from "@/database/prisma"
import { cacheService } from "@/services/cache"
import { personAccess, recordRefusal, untrackLimit } from "@/services/access"
import { factsOf, isChannelOn, noteChannelOff, noticeChannelFacts, touchChannel } from "@/services/channels"
import { recordActivity } from "@/services/slack-users"
import { enqueueNotice } from "@/services/outbox"
import { trackedKey } from "@/services/outbox/keys"
import { slackService } from "@/services/slack"
import { untrack } from "@/services/slack/untrack"
import { onMessageDeleted } from "@/services/trackings"
import { adapterFor, enabledAdapters, matchAll } from "@/providers/registry"
import { type PrRef, type PrSnapshot, providerColumn, refFromColumns, refKey } from "@/providers/types"
import { nudgeUnlinkedPoster } from "@/services/slack/link-nudge"
import { slackSender } from "@/services/slack/sender"
import { unconfiguredHostHint } from "@/services/slack/tracking-ack"
import { logger } from "@/utils/logger"
import { asksForReview, isProcessableMessageSubtype, selectUntrackedRefs } from "@/utils/slack"
import { findUnconfiguredPrHosts } from "@/utils/unconfigured-hosts"
import { NOTICE_KIND } from "@/services/outbox/types"

type Channel = NonNullable<ConversationsInfoResponse["channel"]>

export function registerPrTrackingHandlers(app: App, isMittenBot: (botId: string) => Promise<boolean>): void {
  // Handle message shortcut for tracking PRs
  app.shortcut(SHORTCUTS.TRACK_PRS, async ({ shortcut, ack, client: shortcutClient }) => {
    await ack()

    // Type guard to ensure this is a message shortcut
    if (shortcut.type !== "message_action") {
      logger.warn("track_prs_shortcut called with non-message shortcut type", { type: shortcut.type })
      return
    }

    try {
      logger.info("Track PRs shortcut triggered", {
        userId: shortcut.user.id,
        channelId: shortcut.channel.id,
        messageTs: shortcut.message.ts,
      })

      // Extract message details
      const message = shortcut.message
      const messageText = ("text" in message ? message.text : "") || ""

      await postUnconfiguredHostHints(shortcut.channel.id, shortcut.user.id, messageText)

      const matches = matchAll(messageText)
      if (matches.length === 0) {
        await slackSender.postEphemeral({
          channel: shortcut.channel.id,
          user: shortcut.user.id,
          text: `${REPLY_EMOJI.FAILED} No PR or MR links found in this message.`,
        })
        return
      }

      // Process the message using the existing handler
      const messageForHandler = {
        ...message,
        text: messageText,
        channel: shortcut.channel.id,
        user: "user" in message ? message.user : shortcut.user.id,
        requester: shortcut.user.id,
        ts: message.ts,
      }

      await handleReviewMessage(messageForHandler, shortcutClient)

      logger.info("Track PRs shortcut processed successfully", {
        userId: shortcut.user.id,
        channelId: shortcut.channel.id,
        prCount: matches.length,
      })
    } catch (error) {
      // Never the whole payload: it carries the verification token and a response_url that can
      // post to the channel for 30 minutes.
      logger.error("Error handling track_prs_shortcut", {
        error,
        userId: shortcut.user.id,
        channelId: shortcut.channel.id,
        messageTs: shortcut.message.ts,
      })

      await slackSender.postEphemeral({
        channel: shortcut.channel.id,
        user: shortcut.user.id,
        text: `${REPLY_EMOJI.FAILED} Failed to track PRs. Please try again.`,
      })
    }
  })

  // Handle message shortcut for untracking PRs
  app.shortcut(SHORTCUTS.UNTRACK_PRS, async ({ shortcut, ack }) => {
    await ack()

    // Type guard to ensure this is a message shortcut
    if (shortcut.type !== "message_action") {
      logger.warn("untrack_prs_shortcut called with non-message shortcut type", { type: shortcut.type })
      return
    }

    try {
      const message = shortcut.message
      const messageTs = message.ts

      logger.info("Untrack PRs shortcut triggered", {
        userId: shortcut.user.id,
        channelId: shortcut.channel.id,
        messageTs,
        threadTs: "thread_ts" in message ? message.thread_ts : undefined,
      })

      // Untrack keys off the message's own ts, matching how Track stores it —
      // so it works on the same surfaces Track does, thread replies included.
      // Rejecting thread replies here left trackings the UI could never remove.
      const { why, ...limit } = await untrackLimit(slackService.getClient(), shortcut.channel.id, shortcut.user.id)
      const count = await untrack(
        { channelId: shortcut.channel.id, messageTs, ...limit },
        { slackUserId: shortcut.user.id, source: "slack" }
      )

      if (count === 0) {
        const text =
          why === "channel_off"
            ? CHANNEL_OFF_UNTRACK_TEXT
            : why === "person_off"
              ? PERSON_OFF_UNTRACK_TEXT
              : `${REPLY_EMOJI.FAILED} No active PR tracking found for this message.`
        await slackSender.postEphemeral({ channel: shortcut.channel.id, user: shortcut.user.id, text })
      } else {
        await recordActivity(shortcut.user.id, "UNTRACKED", {
          channelId: shortcut.channel.id,
          detail: `${count} PR${count === 1 ? "" : "s"}`,
        })
      }
    } catch (error) {
      // Never the whole payload: it carries the verification token and a response_url that can
      // post to the channel for 30 minutes.
      logger.error("Error handling untrack_prs_shortcut", {
        error,
        userId: shortcut.user.id,
        channelId: shortcut.channel.id,
        messageTs: shortcut.message.ts,
      })

      await slackSender.postEphemeral({
        channel: shortcut.channel.id,
        user: shortcut.user.id,
        text: `${REPLY_EMOJI.FAILED} Failed to untrack PRs. Please try again.`,
      })
    }
  })

  // Handle :mitten: reaction as a track-PRs trigger
  app.event("reaction_added", async ({ event, client: reactionClient }) => {
    try {
      // Cheap filter: only care about :mitten: (PR tracking)
      if (event.reaction !== REACTIONS.TRACK) return

      if (event.item.type !== "message") {
        logger.debug("[reaction_added] skip: item is not a message", { itemType: event.item.type })
        return
      }

      logger.info("[reaction_added] received :mitten:", {
        user: event.user,
        itemType: event.item.type,
        channel: "channel" in event.item ? event.item.channel : undefined,
        ts: "ts" in event.item ? event.item.ts : undefined,
      })

      const botUserId = slackService.getBotUserId()
      if (botUserId && event.user === botUserId) {
        logger.debug("[reaction_added] skip: reactor is mitten bot itself", { user: event.user })
        return
      }

      const channelId = event.item.channel
      const messageTs = event.item.ts

      const history = await reactionClient.conversations.history({
        channel: channelId,
        latest: messageTs,
        inclusive: true,
        limit: 1,
      })
      const slackMessage = history.messages?.[0]
      logger.info("[reaction_added] conversations.history result", {
        channelId,
        messageTs,
        gotMessage: !!slackMessage,
        returnedTs: slackMessage?.ts,
        matchesRequested: slackMessage?.ts === messageTs,
        hasText: !!(slackMessage && "text" in slackMessage && slackMessage.text),
        threadTs: slackMessage?.thread_ts,
        botId: slackMessage?.bot_id,
      })

      if (!slackMessage || slackMessage.ts !== messageTs) {
        logger.warn("[reaction_added] skip: history did not return the reacted message", {
          channelId,
          messageTs,
          returnedTs: slackMessage?.ts,
        })
        return
      }
      if (slackMessage.thread_ts && slackMessage.thread_ts !== slackMessage.ts) {
        logger.info("[reaction_added] skip: message is a thread reply", {
          channelId,
          messageTs,
          thread_ts: slackMessage.thread_ts,
        })
        return
      }
      if (slackMessage.bot_id && (await isMittenBot(slackMessage.bot_id))) {
        logger.info("[reaction_added] skip: message authored by mitten bot", {
          channelId,
          messageTs,
          bot_id: slackMessage.bot_id,
        })
        return
      }

      const messageText = "text" in slackMessage ? slackMessage.text : ""
      if (!messageText) {
        logger.info("[reaction_added] skip: message has no text", { channelId, messageTs })
        return
      }

      await postUnconfiguredHostHints(channelId, event.user, messageText)

      const matches = matchAll(messageText)
      logger.info("[reaction_added] PR link match", {
        channelId,
        messageTs,
        textLength: messageText.length,
        matchCount: matches.length,
        matches: matches.map((ref) => ref.url),
      })
      if (matches.length === 0) {
        logger.info("[reaction_added] skip: no PR or MR link in reacted message", {
          channelId,
          messageTs,
        })
        return
      }

      const existingTracking = await prismaClient.pRTracking.findFirst({
        where: {
          channelId,
          messageTs,
          trackingStatus: "TRACKING",
        },
      })
      if (existingTracking) {
        logger.info("[reaction_added] skip: message already tracked", {
          channelId,
          messageTs,
          reactor: event.user,
          existingTrackingId: existingTracking.id,
        })
        return
      }

      logger.info("[reaction_added] triggering PR tracking", {
        channelId,
        messageTs,
        reactor: event.user,
        prCount: matches.length,
      })

      const messageForHandler = {
        text: messageText,
        channel: channelId,
        user: event.user,
        ts: messageTs,
      }
      await handleReviewMessage(messageForHandler, reactionClient)
      logger.info("[reaction_added] handleReviewMessage completed", { channelId, messageTs })
    } catch (error) {
      logger.error("[reaction_added] error", {
        error,
        reaction: event.reaction,
        channel: "channel" in event.item ? event.item.channel : undefined,
        user: event.user,
      })
    }
  })

  // Listen for messages in channels where the bot is present
  app.message(async ({ message, client: msgClient }) => {
    try {
      logger.info("[app.message] received", {
        type: message.type,
        subtype: "subtype" in message ? message.subtype : undefined,
        user: "user" in message ? message.user : undefined,
        channel: message.channel,
        channelType: "channel_type" in message ? message.channel_type : undefined,
        textLength: "text" in message ? message.text?.length : undefined,
        slackTs: message.ts,
        thread_ts: "thread_ts" in message ? message.thread_ts : undefined,
        bot_id: "bot_id" in message ? message.bot_id : undefined,
      })

      // Skip non-standard message events (edits, unfurls, deletes, joins, etc.).
      // message_changed events from link unfurls carry nested content that can
      // re-enter this handler and trigger an infinite reply loop.
      // `file_share` is allowed through: a review request with an attached
      // screenshot arrives as file_share and must still trigger PR tracking.
      const subtype = "subtype" in message ? message.subtype : undefined
      if (message.subtype === "message_deleted") {
        await onMessageDeleted(message.channel, message.deleted_ts)
        return
      }
      // A deleted message that has replies stays as a "This message was deleted" placeholder,
      // which arrives as an edit. Tracking ends there all the same.
      if (message.subtype === "message_changed" && (message.message as { subtype?: string }).subtype === "tombstone") {
        await onMessageDeleted(message.channel, message.message.ts)
        return
      }
      if (!isProcessableMessageSubtype(subtype)) {
        return
      }

      // Only process messages that are not in threads (top-level messages)
      if ("thread_ts" in message && message.thread_ts) {
        logger.info("[app.message] skip: threaded message", {
          channel: message.channel,
          ts: message.ts,
          thread_ts: message.thread_ts,
        })
        return
      }

      // Skip messages from mitten itself (check via app_id)
      if ("bot_id" in message && message.bot_id) {
        const isMitten = await isMittenBot(message.bot_id)
        if (isMitten) {
          logger.info("[app.message] skip: message from mitten bot itself", {
            bot_id: message.bot_id,
            channel: message.channel,
            ts: message.ts,
          })
          return
        }
      }

      // Check if message contains GitHub PR URLs
      if ("text" in message && message.text) {
        logger.info("[app.message] forwarding to handlePRLinkMessage", {
          channel: message.channel,
          ts: message.ts,
          textLength: message.text.length,
          asksForReview: asksForReview(message.text),
        })
        await handlePRLinkMessage(message, msgClient)
      } else {
        logger.info("[app.message] skip handlePRLinkMessage: no text field", {
          channel: message.channel,
          ts: message.ts,
        })
      }
    } catch (error) {
      logger.error("[app.message] error", {
        error,
        channelId: message.channel,
        slackTs: message.ts,
      })
    }
  })
}

async function handlePRLinkMessage(message: any, client: WebClient): Promise<void> {
  const matches = matchAll(message.text)
  const wantsReview = asksForReview(message.text)

  logger.info("[handlePRLinkMessage] entry", {
    channelId: message.channel,
    userId: message.user,
    messageTs: message.ts,
    textLength: message.text.length,
    matchCount: matches.length,
    asksForReview: wantsReview,
  })

  if (!wantsReview) {
    logger.info('[handlePRLinkMessage] skip: text missing "review" keyword', {
      channelId: message.channel,
      messageTs: message.ts,
      prUrls: matches.map((ref) => ref.url),
    })
    return
  }

  // Only a review request earns a hint: any message can quote a link, but this one asked for tracking.
  if (message.user) await postUnconfiguredHostHints(message.channel, message.user, message.text)

  if (matches.length === 0) {
    logger.info("[handlePRLinkMessage] skip: no PR or MR link in message", {
      channelId: message.channel,
      messageTs: message.ts,
    })
    return
  }

  logger.info("[handlePRLinkMessage] forwarding to handleReviewMessage", {
    channelId: message.channel,
    userId: message.user,
    prUrls: matches.map((ref) => ref.url),
  })

  await handleReviewMessage(message, client)
  logger.info("[handlePRLinkMessage] handleReviewMessage completed", {
    channelId: message.channel,
    messageTs: message.ts,
  })
}

export async function handleReviewMessage(message: any, client: WebClient): Promise<void> {
  logger.info("[handleReviewMessage] entry", {
    channelId: message.channel,
    userId: message.user,
    messageTs: message.ts,
  })

  const refs = matchAll(message.text)

  if (refs.length === 0) {
    logger.info("[handleReviewMessage] skip: no PR or MR links found", {
      channelId: message.channel,
      userId: message.user,
    })
    return
  }

  logger.info("[handleReviewMessage] PR links found", {
    channelId: message.channel,
    userId: message.user,
    matches: refs.map((ref) => ref.url),
  })

  // The channel says whether it is shared with another organization; its name is only cosmetic.
  let channel: Channel | undefined
  try {
    channel = (await client.conversations.info({ channel: message.channel })).channel
  } catch (error) {
    logger.error("[handleReviewMessage] conversations.info failed", { channelId: message.channel, error })
  }
  const channelName = channel?.name || "Unknown"

  // Whoever asked: the shortcut's user, the reactor, or the poster.
  const requester: string | undefined = message.requester ?? message.user

  // Slack must say what the channel is and who asked; when it cannot, nothing is tracked.
  if (!channel || !requester) {
    logger.info("[handleReviewMessage] refused: cannot tell the channel or who asked", {
      channelId: message.channel,
      userId: requester,
    })
    if (requester) {
      await slackSender.postEphemeral({ channel: message.channel, user: requester, text: ACCESS_UNKNOWN_TEXT })
    }
    return
  }

  await noticeChannelFacts(message.channel, factsOf(channel))
  if (!(await isChannelOn(message.channel))) {
    logger.info("[handleReviewMessage] refused: mitten is off in this channel", {
      channelId: message.channel,
      userId: requester,
    })
    await noteChannelOff(message.channel, requester)
    await recordRefusal(client, message.channel, requester, "channel_off")
    return
  }

  const access = await personAccess(client, requester)
  if (!access.ok) {
    logger.info("[handleReviewMessage] refused", {
      channelId: message.channel,
      userId: requester,
      refusal: access.reason,
    })
    if (access.reason === "person_off") {
      await recordRefusal(client, message.channel, requester, "person_off")
    } else {
      await slackSender.postEphemeral({ channel: message.channel, user: requester, text: ACCESS_UNKNOWN_TEXT })
    }
    return
  }

  logger.info("[handleReviewMessage] proceeding with binding", {
    channelId: message.channel,
    channelName,
    userId: message.user,
    prUrls: refs.map((ref) => ref.url),
  })

  // Existing-tracking guard: only track PRs not already active on this message.
  // Without it, repeat Track invocations re-post a confirmation and re-point
  // every record's threadTs, orphaning the original update thread. Newly-added
  // PRs reuse that original thread so all updates for a message stay in one place.
  const existingTrackings = await prismaClient.pRTracking.findMany({
    where: { channelId: message.channel, messageTs: message.ts, trackingStatus: "TRACKING" },
  })
  const trackedKeys = new Set(existingTrackings.map((tracking) => refKey(refFromColumns(tracking))))
  const untracked = selectUntrackedRefs(refs, trackedKeys)
  const newRefs = untracked.slice(0, Math.max(0, MAX_TRACKED_PER_MESSAGE - existingTrackings.length))
  if (newRefs.length < untracked.length) {
    await slackSender.postEphemeral({
      channel: message.channel,
      user: requester,
      text: `mitten tracks up to ${MAX_TRACKED_PER_MESSAGE} PRs per message; ${untracked.length - newRefs.length} more were left out.`,
    })
  }

  if (newRefs.length === 0) {
    logger.info("[handleReviewMessage] skip: all PRs already tracked on this message", {
      channelId: message.channel,
      messageTs: message.ts,
    })
    return
  }

  // Anchor add-on PRs to the message's existing tracking thread when one exists, otherwise to the
  // thread the message starts or sits in. Never to a reply: Slack posts a reply to a deleted
  // message at the top of the channel, and the root outlives its replies.
  const existingThreadTs = existingTrackings[0]?.threadTs ?? null
  const anchorTs = existingThreadTs ?? message.thread_ts ?? message.ts

  // Titles make the ack say what was tracked, not just which numbers. A PR the host will not
  // show is still tracked; its line says so.
  const snapshots = await Promise.all(newRefs.map(readSnapshot))
  // A new thread announces each person's first post in it; one tracked before joins were
  // recorded never gains a set, so it does not announce everyone already there.
  if (existingTrackings.length === 0) await cacheService.openThreadParticipants(message.channel, message.ts)
  await touchChannel(message.channel)

  // Store PR tracking information WITH thread timestamp to avoid race conditions
  for (const ref of newRefs) {
    try {
      await prismaClient.pRTracking.upsert({
        where: {
          channelId_messageTs_provider_host_repoPath_number: {
            channelId: message.channel,
            messageTs: message.ts,
            provider: providerColumn(ref.kind),
            host: ref.host,
            repoPath: ref.repoPath,
            number: ref.number,
          },
        },
        update: {
          trackingStatus: "TRACKING",
          threadTs: anchorTs,
          updatedAt: new Date(),
        },
        create: {
          channelId: message.channel,
          channelName,
          messageTs: message.ts,
          threadTs: anchorTs,
          provider: providerColumn(ref.kind),
          host: ref.host,
          repoPath: ref.repoPath,
          number: ref.number,
          url: ref.url,
          createdByUserId: message.user,
        },
      })

      await cacheService.onPRTrackingChanged(ref)

      logger.info("PR tracking created/updated", {
        channelId: message.channel,
        channelName,
        threadTs: anchorTs,
        prUrl: ref.url,
        repoPath: ref.repoPath,
        prNumber: ref.number,
      })
    } catch (error) {
      logger.error("Error creating PR tracking", { error, prUrl: ref.url })
    }
  }

  for (const ref of newRefs) {
    await recordActivity(requester, "TRACKED", { channelId: message.channel, prUrl: ref.url })
  }

  // "Now tracking" goes through the channel's outbox, after the trackings exist. If the thread
  // turns out to be gone (the message was deleted before this ran), the outbox worker takes the
  // reply back and stops these trackings, the same end state as never tracking them.
  try {
    await enqueueNotice({
      key: trackedKey(
        message.channel,
        message.ts,
        newRefs.map((ref) => refKey(ref)),
        Date.now()
      ),
      channelId: message.channel,
      threadTs: anchorTs,
      notice: {
        kind: NOTICE_KIND.TRACKED,
        lines: newRefs.map((ref, i) => ({ ref, title: snapshots[i]?.title ?? null })),
      },
    })
  } catch (error) {
    logger.error("[handleReviewMessage] could not queue the tracking confirmation", {
      error,
      channelId: message.channel,
      threadTs: anchorTs,
    })
  }

  if (message.user)
    await nudgeUnlinkedPoster(
      message.channel,
      message.user,
      newRefs.map((ref) => ref.kind)
    )
}

/** A PR's snapshot for the ack, or null when its host cannot read it or the read failed. */
async function readSnapshot(ref: PrRef): Promise<PrSnapshot | null> {
  try {
    return (await adapterFor(ref.kind)?.getPr(ref)) ?? null
  } catch (error) {
    logger.warn("Could not read a PR for the tracking ack", { error, prUrl: ref.url })
    return null
  }
}

/** One ephemeral line per host whose links look like PRs/MRs but have no enabled adapter. */
async function postUnconfiguredHostHints(channel: string, user: string, text: string): Promise<void> {
  const hosts = findUnconfiguredPrHosts(
    text,
    enabledAdapters().map((adapter) => adapter.host)
  )
  for (const host of hosts) {
    try {
      await slackSender.postEphemeral({ channel, user, text: unconfiguredHostHint(host) })
    } catch (error) {
      logger.warn("Could not post the unconfigured-host hint", { error, prHost: host, channelId: channel })
    }
  }
}

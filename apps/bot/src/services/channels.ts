import type { WebClient } from "@slack/web-api"

import { CHANNEL_OFF_TEXT, channelWaitingText } from "@/constants"
import { prismaClient } from "@/database/prisma"
import { accessSettings } from "@/services/access-settings"
import { approvalSettled, notifyAdmins } from "@/services/approvals"
import { pauseService } from "@/services/pause"
import { redisService } from "@/services/redis"
import { slackSender } from "@/services/slack/sender"
import { logger } from "@/utils/logger"

/** How long a channel's on/off is reused per process, as for the pause switch. */
const CACHE_MS = 5_000

/** A channel's last activity is written at most this often. */
const TOUCH_EVERY_SECONDS = 60

const keyOf = {
  /** Present once a person has been told this channel is off; cleared when it is turned on. */
  offNoted: (channelId: string, slackUserId: string) => `channel_off_noted:${channelId}:${slackUserId}`,
  offNotedIn: (channelId: string) => `channel_off_noted:${channelId}:*`,
  touched: (channelId: string) => `channel_touch:${channelId}`,
}

/** What Slack says about a channel that decides its starting state. */
export interface ChannelFacts {
  name: string | null
  isPrivate: boolean
  isShared: boolean
}

export function factsOf(channel: {
  name?: string
  is_private?: boolean
  is_group?: boolean
  is_ext_shared?: boolean
  is_pending_ext_shared?: boolean
}): ChannelFacts {
  return {
    name: channel.name || null,
    isPrivate: Boolean(channel.is_private || channel.is_group),
    isShared: Boolean(channel.is_ext_shared || channel.is_pending_ext_shared),
  }
}

async function readFacts(client: WebClient, channelId: string): Promise<ChannelFacts> {
  const { channel } = await client.conversations.info({ channel: channelId })
  if (!channel) throw new Error("Slack returned no channel")
  return factsOf(channel)
}

const onCache = new Map<string, { on: boolean; at: number }>()

/**
 * Whether mitten works in a channel. A channel with no row is on: mitten was in it before
 * channels were recorded, and the boot sync records it as on.
 *
 * Fails open, like the pause switch: an unreadable row reads as on, since a database outage
 * already stops tracking, and dropping every post for it would lose them for good.
 */
export async function isChannelOn(channelId: string, now = Date.now()): Promise<boolean> {
  const hit = onCache.get(channelId)
  if (hit && now - hit.at < CACHE_MS) return hit.on
  let on = true
  try {
    const row = await prismaClient.slackChannel.findUnique({
      where: { channelId },
      select: { enabled: true },
    })
    on = row?.enabled ?? true
  } catch (error) {
    logger.warn("Could not read whether a channel is on; treating it as on", { error, channelId })
  }
  onCache.set(channelId, { on, at: now })
  return on
}

/** Tests only: forget every cached on/off. */
export function clearChannelCache(): void {
  onCache.clear()
}

/**
 * mitten was added to a channel. A channel seen for the first time starts on or off by the
 * settings at this moment (the shared-channel default when it is shared, the new-channel default
 * otherwise), and the person who invited it is told when it starts off. A channel mitten comes
 * back to keeps its switch. Answers whether the channel now waits for an admin.
 */
export async function channelJoined(client: WebClient, channelId: string, inviterId?: string): Promise<boolean> {
  const facts = await readFacts(client, channelId)
  const existing = await prismaClient.slackChannel.findUnique({ where: { channelId } })

  if (existing) {
    await prismaClient.slackChannel.update({
      where: { channelId },
      data: { ...facts, memberOfChannel: true },
    })
    if (facts.isShared && !existing.isShared && existing.enabled) {
      await turnOffForSharing(channelId, facts)
      return true
    }
    return false
  }

  const settings = await accessSettings.get()
  const enabled = facts.isShared ? settings.sharedChannelsOn : settings.newChannelsOn
  await prismaClient.slackChannel.create({
    data: { channelId, ...facts, enabled, waiting: !enabled, joinedAt: new Date() },
  })
  onCache.delete(channelId)
  logger.info("mitten joined a channel", { channelId, channelOn: enabled, isShared: facts.isShared })

  if (!enabled) {
    if (inviterId) await tellInviter(channelId, inviterId, facts.name)
    await notifyAdmins({ kind: "channel", channelId, name: facts.name, isPrivate: facts.isPrivate, why: "joined" })
  }
  return !enabled
}

/** The inviter's note: in the channel if Slack allows, otherwise a DM. None while paused. Never throws. */
async function tellInviter(channelId: string, inviterId: string, channelName: string | null): Promise<void> {
  if (await pauseService.isPaused()) return
  const text = channelWaitingText(channelName)
  // The inviter now knows; their first try in this channel would only repeat it.
  await redisService.setnx(keyOf.offNoted(channelId, inviterId), "1")
  try {
    await slackSender.postEphemeral({ channel: channelId, user: inviterId, text })
    return
  } catch (error) {
    logger.info("Could not tell the inviter in the channel; trying a DM", { error, channelId, slackUserId: inviterId })
  }
  try {
    const dm = await slackSender.openDm(inviterId)
    if (dm) await slackSender.post({ channel: dm, text })
  } catch (error) {
    logger.warn("Could not tell the inviter that the channel is off", { error, channelId, slackUserId: inviterId })
  }
}

/** mitten was removed from a channel. Its switch is kept for if it comes back. */
export async function channelLeft(channelId: string): Promise<void> {
  await prismaClient.slackChannel.updateMany({ where: { channelId }, data: { memberOfChannel: false } })
  logger.info("mitten left a channel", { channelId })
}

/**
 * A channel was shared with another organization, or stopped being shared with one. Becoming
 * shared turns mitten off there, whatever an admin set before: the channel's audience changed.
 * Answers whether the channel now waits for an admin.
 */
export async function channelSharingChanged(client: WebClient, channelId: string): Promise<boolean> {
  const facts = await readFacts(client, channelId)
  const existing = await prismaClient.slackChannel.findUnique({ where: { channelId } })
  if (!existing) return channelJoined(client, channelId)
  await prismaClient.slackChannel.update({ where: { channelId }, data: facts })
  if (facts.isShared && !existing.isShared && existing.enabled) {
    await turnOffForSharing(channelId, facts)
    return true
  }
  return false
}

/**
 * What Slack showed about a channel while someone used mitten there. Catches what a missed event
 * would have told: a channel joined without its join event (the boot sync already recorded every
 * older one, so it starts by the defaults), or one that became shared. Answers whether the
 * channel now waits for an admin. Never throws.
 */
export async function noticeChannelFacts(channelId: string, facts: ChannelFacts): Promise<boolean> {
  try {
    const existing = await prismaClient.slackChannel.findUnique({ where: { channelId } })
    if (!existing) {
      const settings = await accessSettings.get()
      const enabled = facts.isShared ? settings.sharedChannelsOn : settings.newChannelsOn
      await prismaClient.slackChannel.create({ data: { channelId, ...facts, enabled, waiting: !enabled } })
      onCache.delete(channelId)
      if (!enabled)
        await notifyAdmins({ kind: "channel", channelId, name: facts.name, isPrivate: facts.isPrivate, why: "joined" })
      return !enabled
    }
    if (facts.isShared && !existing.isShared) {
      await prismaClient.slackChannel.update({ where: { channelId }, data: facts })
      if (existing.enabled) {
        await turnOffForSharing(channelId, facts)
        return true
      }
    }
  } catch (error) {
    logger.warn("Could not record what Slack says about a channel", { error, channelId })
  }
  return false
}

async function turnOffForSharing(channelId: string, facts: ChannelFacts): Promise<void> {
  await prismaClient.slackChannel.update({
    where: { channelId },
    data: { enabled: false, waiting: true, isShared: true, enabledByEmail: null },
  })
  onCache.delete(channelId)
  logger.info("A channel became shared with another organization; mitten turned off there", { channelId })
  await notifyAdmins({ kind: "channel", channelId, name: facts.name, isPrivate: facts.isPrivate, why: "shared" })
}

/**
 * An admin turns mitten on or off in a channel. Turning it on lets everyone who was told it was
 * off be told again if it is turned off later. Returns the channel, or null when mitten has never
 * been in it. Throws when the write fails.
 */
export async function setChannelOn(channelId: string, on: boolean, by: { email: string }) {
  const { count } = await prismaClient.slackChannel.updateMany({
    where: { channelId },
    data: { enabled: on, waiting: false, enabledByEmail: by.email },
  })
  if (count === 0) return null
  onCache.delete(channelId)
  if (on) {
    await approvalSettled({ kind: "channel", channelId })
    try {
      await redisService.del(...(await redisService.scanKeys(keyOf.offNotedIn(channelId))))
    } catch (error) {
      logger.warn("Could not reset who was told a channel is off", { error, channelId })
    }
  }
  logger.info("An admin switched a channel", { channelId, channelOn: on })
  return prismaClient.slackChannel.findUnique({ where: { channelId } })
}

/**
 * Tells someone, privately in the channel, that mitten is off there: once per person per channel
 * until it is turned on. Nothing happens when Slack refuses the note. Never throws.
 */
export async function noteChannelOff(channelId: string, slackUserId: string): Promise<void> {
  if (!(await redisService.setnx(keyOf.offNoted(channelId, slackUserId), "1"))) return
  try {
    await slackSender.postEphemeral({ channel: channelId, user: slackUserId, text: CHANNEL_OFF_TEXT })
  } catch (error) {
    logger.info("Could not tell someone the channel is off", { error, channelId, slackUserId })
  }
}

/** Marks a channel active now, at most once a minute. Best effort; never throws. */
export async function touchChannel(channelId: string, now = new Date()): Promise<void> {
  try {
    if (!(await redisService.setnx(keyOf.touched(channelId), "1", TOUCH_EVERY_SECONDS))) return
    await prismaClient.slackChannel.updateMany({ where: { channelId }, data: { lastActivityAt: now } })
  } catch (error) {
    logger.warn("Could not mark a channel active", { error, channelId })
  }
}

/**
 * Records every channel mitten is in that has no row yet, as on: these are the channels it
 * worked in before channels were recorded. Never changes a channel already recorded. Run at boot;
 * throws when Slack or the database fails, and the caller logs it.
 */
export async function syncChannels(client: WebClient): Promise<number> {
  let cursor: string | undefined
  let created = 0
  do {
    const page = await client.users.conversations({
      types: "public_channel,private_channel",
      exclude_archived: true,
      limit: 200,
      ...(cursor && { cursor }),
    })
    const rows = (page.channels ?? []).flatMap((channel) =>
      channel.id ? [{ channelId: channel.id, ...factsOf(channel), enabled: true }] : []
    )
    if (rows.length) created += (await prismaClient.slackChannel.createMany({ data: rows, skipDuplicates: true })).count
    cursor = page.response_metadata?.next_cursor || undefined
  } while (cursor)
  logger.info("Synced the channels mitten is in", { channelsCreated: created })
  return created
}

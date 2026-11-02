import type { AccessSettingValues } from "@mitten/wire"
import type { SlackUserKind } from "@mitten/db"
import type { WebClient } from "@slack/web-api"

import { PERSON_OFF_TEXT } from "@/constants"
import { prismaClient } from "@/database/prisma"
import { accessSettings } from "@/services/access-settings"
import { approvalSettled, notifyAdmins, tellPersonTurnedOn } from "@/services/approvals"
import { isChannelOn } from "@/services/channels"
import { redisService } from "@/services/redis"
import { kindOf, readSlackUser, recordActivity, seeUser } from "@/services/slack-users"
import { slackSender } from "@/services/slack/sender"
import { logger } from "@/utils/logger"

/**
 * Who may track where. Every way into tracking or untracking from Slack asks here; the console's
 * Stop button is an admin action and does not.
 *
 *   paused                     -> nothing (the pause gate, before any of this)
 *   mitten off in the channel  -> nobody tracks there (`services/channels.ts`)
 *   the person's own switch    -> the switch
 *   otherwise                  -> the settings default for their kind (member, guest, external)
 *
 * Whoever may not track can still untrack the PRs they started: untracking only ever stops posts.
 */

const keyOf = {
  /** Present once a person has been told tracking is off for them; cleared when an admin turns it on. */
  offNoted: (slackUserId: string) => `user_off_noted:${slackUserId}`,
}

/** The default for a kind of person, from the console's settings. */
export function defaultMayTrack(kind: SlackUserKind, settings: AccessSettingValues): boolean {
  if (kind === "GUEST") return settings.guestsMayTrack
  if (kind === "EXTERNAL") return settings.externalMayTrack
  return settings.membersMayTrack
}

/** A person's own switch when an admin set one, otherwise the default for their kind. */
export function effectiveMayTrack(
  user: { kind: SlackUserKind; mayTrack: boolean | null },
  settings: AccessSettingValues
): boolean {
  return user.mayTrack ?? defaultMayTrack(user.kind, settings)
}

export type PersonAccess = { ok: true } | { ok: false; reason: "person_off" | "unknown" }

/**
 * Whether a person may track, read fresh from Slack, which also records them for the console's
 * Users page. `unknown` when Slack or the database cannot say: the caller refuses, as before.
 */
export async function personAccess(client: WebClient, slackUserId: string): Promise<PersonAccess> {
  try {
    const user = await seeUser(client, slackUserId)
    return effectiveMayTrack(user, await accessSettings.get()) ? { ok: true } : { ok: false, reason: "person_off" }
  } catch (error) {
    logger.warn("Could not check whether a person may track", { error, slackUserId })
    return { ok: false, reason: "unknown" }
  }
}

/**
 * The same answer without recording anyone, for the App Home tab: opening it is not using
 * mitten. Null when Slack cannot say.
 */
export async function peekMayTrack(client: WebClient, slackUserId: string): Promise<boolean | null> {
  try {
    const [info, row, settings] = await Promise.all([
      readSlackUser(client, slackUserId),
      prismaClient.slackUser.findUnique({ where: { slackUserId }, select: { mayTrack: true } }),
      accessSettings.get(),
    ])
    return effectiveMayTrack({ kind: kindOf(info), mayTrack: row?.mayTrack ?? null }, settings)
  } catch (error) {
    logger.warn("Could not read whether a person may track", { error, slackUserId })
    return null
  }
}

export type RefusalReason = "person_off" | "channel_off"

/**
 * Records a refused attempt on the person's activity. A person refused because tracking is off
 * for them is also told, privately in the channel, once until an admin turns them on; and is
 * marked refused, which shows them on the Users page and earns them a DM when turned on.
 * Never throws.
 */
export async function recordRefusal(
  client: WebClient,
  channelId: string,
  slackUserId: string,
  reason: RefusalReason
): Promise<void> {
  if (reason === "channel_off") {
    // A refusal for the channel still lists the person, so an admin sees who wanted it.
    try {
      await seeUser(client, slackUserId)
    } catch (error) {
      logger.warn("Could not read a refused Slack user", { error, slackUserId })
    }
  }
  await recordActivity(slackUserId, "REFUSED", { channelId, detail: reason })
  if (reason !== "person_off") return

  try {
    await prismaClient.slackUser.updateMany({ where: { slackUserId }, data: { refusedAt: new Date() } })
    const user = await prismaClient.slackUser.findUnique({ where: { slackUserId } })
    // A full member turned off was turned off by an admin; a guest or someone from another
    // organization is refused by default, and admins may not know they want in.
    if (user && user.kind !== "MEMBER") {
      await notifyAdmins({ kind: "person", slackUserId, name: user.name, userKind: user.kind })
    }
  } catch (error) {
    logger.warn("Could not mark a Slack user refused", { error, slackUserId })
  }
  if (!(await redisService.setnx(keyOf.offNoted(slackUserId), "1"))) return
  try {
    await slackSender.postEphemeral({ channel: channelId, user: slackUserId, text: PERSON_OFF_TEXT })
  } catch (error) {
    logger.info("Could not tell someone tracking is off for them", { error, channelId, slackUserId })
  }
}

/**
 * What a Slack untrack may cover: everything when the person may track in this channel, only the
 * trackings they started otherwise. `why` names the reason for the reply when nothing of theirs
 * was there.
 */
export async function untrackLimit(
  client: WebClient,
  channelId: string,
  slackUserId: string
): Promise<{ createdBy?: string; why?: RefusalReason }> {
  if (!(await isChannelOn(channelId))) return { createdBy: slackUserId, why: "channel_off" }
  const access = await personAccess(client, slackUserId)
  return access.ok ? {} : { createdBy: slackUserId, why: "person_off" }
}

export interface PersonSwitchChange {
  before: boolean
  after: boolean
  /** Whether the person had been refused, so they are waiting to hear. */
  wasRefused: boolean
}

/**
 * An admin sets a person's switch: true or false, or null to go back to the default for their
 * kind. Turning someone on lets them be told again if they are turned off later. Null when the
 * person has never used mitten. Throws when the write fails.
 */
export async function setPersonMayTrack(
  slackUserId: string,
  mayTrack: boolean | null,
  by: { email: string }
): Promise<PersonSwitchChange | null> {
  const user = await prismaClient.slackUser.findUnique({ where: { slackUserId } })
  if (!user) return null
  const settings = await accessSettings.get()
  const before = effectiveMayTrack(user, settings)

  await prismaClient.slackUser.update({
    where: { slackUserId },
    data: {
      mayTrack,
      mayTrackByEmail: mayTrack === null ? null : by.email,
      mayTrackAt: mayTrack === null ? null : new Date(),
      ...(effectiveMayTrack({ kind: user.kind, mayTrack }, settings) && { refusedAt: null }),
    },
  })
  const after = effectiveMayTrack({ kind: user.kind, mayTrack }, settings)
  if (after) {
    await redisService.del(keyOf.offNoted(slackUserId))
    await approvalSettled({ kind: "person", slackUserId })
    // Someone refused before is waiting to hear; anyone else never noticed a change.
    if (!before && user.refusedAt !== null) await tellPersonTurnedOn(slackUserId)
  }

  const detail = `${mayTrack === null ? "reset to default" : mayTrack ? "turned on" : "turned off"} by ${by.email}`
  await recordActivity(slackUserId, "SWITCH_CHANGED", { detail })
  logger.info("An admin switched a person's tracking", { slackUserId, mayTrackBefore: before, mayTrackAfter: after })
  return { before, after, wasRefused: user.refusedAt !== null }
}

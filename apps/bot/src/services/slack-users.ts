import type { Prisma, SlackUserKind, UserActivityKind } from "@mitten/db"
import type { WebClient } from "@slack/web-api"

import { USER_ACTIVITY_DAYS } from "@/constants"
import { prismaClient } from "@/database/prisma"
import { redisService } from "@/services/redis"
import { logger } from "@/utils/logger"

/** `lastActiveAt` is written at most this often per person, so a busy channel is not a write per message. */
const TOUCH_EVERY_SECONDS = 60

const keyOf = {
  touched: (slackUserId: string) => `user_touch:${slackUserId}`,
}

/** This workspace's team id, from `auth.test` at boot (`SlackService.initialize`). */
let workspaceTeamId: string | null = null

export function setWorkspaceTeamId(teamId: string | null): void {
  workspaceTeamId = teamId
}

/** The fields of a `users.info` answer this module reads. */
export interface SlackUserInfo {
  id?: string
  team_id?: string
  name?: string
  real_name?: string
  is_restricted?: boolean
  is_ultra_restricted?: boolean
  profile?: { display_name?: string; real_name?: string; image_72?: string }
}

/**
 * What kind of person a Slack account is, for the access defaults: a guest of this workspace, a
 * member of another organization (a Slack Connect channel), or a full member. Another team is
 * only recognized when this workspace's own team id is known.
 */
export function kindOf(user: SlackUserInfo, ownTeamId: string | null = workspaceTeamId): SlackUserKind {
  if (ownTeamId && user.team_id && user.team_id !== ownTeamId) return "EXTERNAL"
  if (user.is_restricted || user.is_ultra_restricted) return "GUEST"
  return "MEMBER"
}

function displayName(user: SlackUserInfo): string | null {
  return user.profile?.display_name || user.profile?.real_name || user.real_name || user.name || null
}

/**
 * Reads a person from Slack and records them: name, avatar, team and kind. Called each time they
 * try to track, so a guest made a full member stops counting as a guest on their next try.
 * Throws when Slack or the database fails; the caller decides whether that refuses.
 */
export async function seeUser(client: WebClient, slackUserId: string) {
  const info = await readSlackUser(client, slackUserId)
  const fields = {
    teamId: info.team_id ?? null,
    name: displayName(info),
    avatarUrl: info.profile?.image_72 ?? null,
    kind: kindOf(info),
  }
  return prismaClient.slackUser.upsert({
    where: { slackUserId },
    create: { slackUserId, ...fields },
    update: fields,
  })
}

/** `users.info` for one person. Throws when Slack fails or answers without a user. */
export async function readSlackUser(client: WebClient, slackUserId: string): Promise<SlackUserInfo> {
  const { user } = await client.users.info({ user: slackUserId })
  if (!user) throw new Error("Slack returned no user")
  return user as SlackUserInfo
}

/** Marks a known person active now, at most once a minute. Best effort; never throws. */
export async function touchUser(slackUserId: string, now = new Date()): Promise<void> {
  try {
    if (!(await redisService.setnx(keyOf.touched(slackUserId), "1", TOUCH_EVERY_SECONDS))) return
    await prismaClient.slackUser.updateMany({ where: { slackUserId }, data: { lastActiveAt: now } })
  } catch (error) {
    logger.warn("Could not mark a Slack user active", { error, slackUserId })
  }
}

export interface ActivityFields {
  channelId?: string | null
  prUrl?: string | null
  detail?: string | null
}

/**
 * Adds a line to a person's activity on the console's user page. The person must already be
 * recorded (`seeUser`); an unknown one is skipped. Best effort: the activity log only describes
 * what happened, so a failure here never stops the work itself.
 */
export async function recordActivity(
  slackUserId: string,
  kind: UserActivityKind,
  fields: ActivityFields = {}
): Promise<void> {
  try {
    const known = await prismaClient.slackUser.count({ where: { slackUserId } })
    if (!known) return
    await prismaClient.userActivity.create({ data: { slackUserId, kind, ...fields } })
  } catch (error) {
    logger.warn("Could not record a Slack user's activity", { error, slackUserId, activityKind: kind })
  }
  await touchUser(slackUserId)
}

/**
 * Records a person (from Slack) and a line of their activity. For actions that happen outside a
 * tracking check, such as linking an account or running a command. Never throws.
 */
export async function noteUser(
  client: WebClient,
  slackUserId: string,
  kind: UserActivityKind,
  fields: ActivityFields = {}
): Promise<void> {
  try {
    await seeUser(client, slackUserId)
  } catch (error) {
    logger.warn("Could not read a Slack user to record their activity", { error, slackUserId })
  }
  await recordActivity(slackUserId, kind, fields)
}

/** Deletes activity older than `USER_ACTIVITY_DAYS`. For the daily cleanup job; throws on failure. */
export async function pruneUserActivity(now = Date.now()): Promise<number> {
  const where: Prisma.UserActivityWhereInput = {
    createdAt: { lt: new Date(now - USER_ACTIVITY_DAYS * 24 * 60 * 60 * 1000) },
  }
  const { count } = await prismaClient.userActivity.deleteMany({ where })
  return count
}

import {
  ACCESS_SETTING_LABELS,
  type AccessSettingValues,
  type AccessSettingsView,
  type ActionResult,
  type ActivityRow,
  type ChannelList,
  type ChannelStatusFilter,
  SLACK_USER_KINDS,
  type SlackUserKind,
  type UserDetail,
  type UserList,
  type UserRow,
} from "@mitten/wire"
import type { Prisma } from "@mitten/db"

import { prismaClient } from "@/database/prisma"
import { defaultMayTrack, effectiveMayTrack, setPersonMayTrack } from "@/services/access"
import { accessSettings } from "@/services/access-settings"
import { type AdminActor, recordAudit } from "@/services/admin/audit"
import { setChannelOn } from "@/services/channels"

/**
 * The console's Settings, Channels and Users pages. Reads answer the page; each write is checked
 * by the route, carried out by the same function Slack's side uses, and audited here.
 */

// ── Settings ────────────────────────────────────────────────────────────────

/** `GET /admin/settings` */
export async function settingsView(): Promise<AccessSettingsView> {
  const [snapshot, row, byKind, channelsIn] = await Promise.all([
    accessSettings.snapshot(0),
    prismaClient.accessSettings.findUnique({ where: { id: 1 }, select: { updatedByEmail: true, updatedAt: true } }),
    prismaClient.slackUser.groupBy({ by: ["kind"], where: { mayTrack: null }, _count: { _all: true } }),
    prismaClient.slackChannel.count({ where: { memberOfChannel: true } }),
  ])
  const withoutSwitch = Object.fromEntries(SLACK_USER_KINDS.map((kind) => [kind, 0])) as Record<SlackUserKind, number>
  for (const group of byKind) withoutSwitch[group.kind] = group._count._all
  return {
    ...snapshot,
    updatedByEmail: row?.updatedByEmail ?? null,
    updatedAt: row?.updatedAt.getTime() ?? null,
    withoutSwitch,
    channelsIn,
  }
}

const SETTING_FIELDS = Object.keys(ACCESS_SETTING_LABELS) as (keyof AccessSettingValues)[]

/** The request body's values, if it names every setting as a boolean and nothing else. */
export function parseSettingValues(raw: unknown): AccessSettingValues | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const entries = Object.entries(raw)
  if (entries.length !== SETTING_FIELDS.length) return null
  if (!entries.every(([key, value]) => (SETTING_FIELDS as string[]).includes(key) && typeof value === "boolean")) {
    return null
  }
  return raw as AccessSettingValues
}

const onOff = (value: boolean) => (value ? "on" : "off")

/** `POST /admin/settings`: one audit entry per setting that changed. */
export async function saveSettings(
  values: AccessSettingValues,
  version: number,
  actor: AdminActor
): Promise<ActionResult> {
  const before = (await accessSettings.snapshot(0)).values
  const result = await accessSettings.save(values, version, actor)
  if (!result.ok) {
    return { ok: false, message: "Another admin changed these settings. Reload to see their values." }
  }
  if (result.changed.length === 0) return { ok: true, message: "Nothing changed." }
  for (const field of result.changed) {
    await recordAudit(actor, {
      action: "save_settings",
      target: ACCESS_SETTING_LABELS[field],
      ok: true,
      message: `${onOff(before[field])} → ${onOff(values[field])}`,
    })
  }
  const count = result.changed.length
  return { ok: true, message: `Saved ${count} change${count === 1 ? "" : "s"}.` }
}

// ── Channels ────────────────────────────────────────────────────────────────

export interface ChannelFilter {
  status: ChannelStatusFilter | null
  shared: boolean
  query: string | null
  page: number
  size: number
}

/** `GET /admin/channels`: waiting channels first, then the ones mitten is in, by name. */
export async function listChannels(filter: ChannelFilter): Promise<ChannelList> {
  const { status, shared, query, page, size } = filter
  const where: Prisma.SlackChannelWhereInput = {
    ...(status === "on" ? { enabled: true } : {}),
    ...(status === "off" ? { enabled: false } : {}),
    ...(status === "waiting" ? { waiting: true } : {}),
    ...(shared ? { isShared: true } : {}),
    ...(query ? { name: { contains: query.replace(/^#/, ""), mode: "insensitive" } } : {}),
  }
  const [total, rows, settings] = await Promise.all([
    prismaClient.slackChannel.count({ where }),
    prismaClient.slackChannel.findMany({
      where,
      orderBy: [{ waiting: "desc" }, { memberOfChannel: "desc" }, { name: "asc" }],
      skip: (page - 1) * size,
      take: size,
    }),
    accessSettings.get(),
  ])
  const counts = await prismaClient.pRTracking.groupBy({
    by: ["channelId"],
    where: { channelId: { in: rows.map((row) => row.channelId) }, trackingStatus: "TRACKING" },
    _count: { _all: true },
  })
  const tracking = new Map(counts.map((count) => [count.channelId, count._count._all]))

  return {
    total,
    page,
    size,
    newChannelsOn: settings.newChannelsOn,
    sharedChannelsOn: settings.sharedChannelsOn,
    rows: rows.map((row) => ({
      id: row.channelId,
      name: row.name,
      isPrivate: row.isPrivate,
      isShared: row.isShared,
      enabled: row.enabled,
      waiting: row.waiting,
      memberOfChannel: row.memberOfChannel,
      enabledByEmail: row.enabledByEmail,
      tracking: tracking.get(row.channelId) ?? 0,
      joinedAt: row.joinedAt.getTime(),
      lastActivityAt: row.lastActivityAt?.getTime() ?? null,
    })),
  }
}

/** `POST /admin/channels/:id`. Null when mitten has never been in the channel. */
export async function setChannel(channelId: string, enabled: boolean, actor: AdminActor): Promise<ActionResult | null> {
  const channel = await setChannelOn(channelId, enabled, actor)
  if (!channel) return null
  const name = channel.name ? `#${channel.name}` : channelId
  const result = {
    ok: true,
    message: enabled
      ? `mitten is on in ${name}. The next event on a PR tracked there posts; nothing missed is replayed.`
      : `mitten is off in ${name}. Nothing posts there until you turn it back on.`,
  }
  await recordAudit(actor, { action: "set_channel", target: name, ...result })
  return result
}

// ── Users ───────────────────────────────────────────────────────────────────

export interface UserFilter {
  kind: SlackUserKind | null
  tracking: boolean | null
  refused: boolean
  query: string | null
  page: number
  size: number
}

/** The people whose answer is `on`: a switch saying so, or no switch and a default saying so. */
export function trackingIs(on: boolean, settings: AccessSettingValues): Prisma.SlackUserWhereInput {
  const kinds = SLACK_USER_KINDS.filter((kind) => defaultMayTrack(kind, settings) === on)
  return { OR: [{ mayTrack: on }, { mayTrack: null, kind: { in: [...kinds] } }] }
}

type UserRecord = Prisma.SlackUserGetPayload<object>

function switchOf(user: UserRecord, settings: AccessSettingValues): UserRow["tracking"] {
  return {
    mayTrack: effectiveMayTrack(user, settings),
    source: user.mayTrack === null ? "default" : "admin",
    setByEmail: user.mayTrackByEmail,
    setAt: user.mayTrackAt?.getTime() ?? null,
  }
}

async function userRows(users: UserRecord[], settings: AccessSettingValues): Promise<UserRow[]> {
  const ids = users.map((user) => user.slackUserId)
  const [links, started] = await Promise.all([
    prismaClient.accountLink.findMany({
      where: { slackUserId: { in: ids } },
      select: { slackUserId: true, provider: true, host: true, username: true },
    }),
    prismaClient.pRTracking.groupBy({
      by: ["createdByUserId"],
      where: { createdByUserId: { in: ids }, trackingStatus: "TRACKING" },
      _count: { _all: true },
    }),
  ])
  const trackingNow = new Map(started.map((group) => [group.createdByUserId, group._count._all]))
  return users.map((user) => ({
    id: user.slackUserId,
    name: user.name,
    avatarUrl: user.avatarUrl,
    kind: user.kind,
    tracking: switchOf(user, settings),
    refusedAt: user.refusedAt?.getTime() ?? null,
    accounts: links
      .filter((link) => link.slackUserId === user.slackUserId)
      .map(({ provider, host, username }) => ({ provider, host, username })),
    trackingNow: trackingNow.get(user.slackUserId) ?? 0,
    lastActiveAt: user.lastActiveAt.getTime(),
  }))
}

/** `GET /admin/users`: people refused most recently first, then the most recently active. */
export async function listUsers(filter: UserFilter): Promise<UserList> {
  const { kind, tracking, refused, query, page, size } = filter
  const settings = await accessSettings.get()
  const where: Prisma.SlackUserWhereInput = {
    AND: [
      kind ? { kind } : {},
      tracking === null ? {} : trackingIs(tracking, settings),
      refused ? { refusedAt: { not: null } } : {},
      query
        ? {
            OR: [
              { name: { contains: query.replace(/^@/, ""), mode: "insensitive" } },
              { slackUserId: query.toUpperCase() },
            ],
          }
        : {},
    ],
  }
  const [total, users] = await Promise.all([
    prismaClient.slackUser.count({ where }),
    prismaClient.slackUser.findMany({
      where,
      orderBy: [{ refusedAt: { sort: "desc", nulls: "last" } }, { lastActiveAt: "desc" }],
      skip: (page - 1) * size,
      take: size,
    }),
  ])
  return {
    total,
    page,
    size,
    defaults: Object.fromEntries(SLACK_USER_KINDS.map((k) => [k, defaultMayTrack(k, settings)])) as Record<
      SlackUserKind,
      boolean
    >,
    rows: await userRows(users, settings),
  }
}

/** `GET /admin/users/:id`. Null for someone who never used mitten. */
export async function userDetail(slackUserId: string, page: number, size: number): Promise<UserDetail | null> {
  const user = await prismaClient.slackUser.findUnique({ where: { slackUserId } })
  if (!user) return null
  const settings = await accessSettings.get()
  const [rows, trackingsStarted, total, activities] = await Promise.all([
    userRows([user], settings),
    prismaClient.pRTracking.count({ where: { createdByUserId: slackUserId } }),
    prismaClient.userActivity.count({ where: { slackUserId } }),
    prismaClient.userActivity.findMany({
      where: { slackUserId },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * size,
      take: size,
    }),
  ])
  const channelIds = [...new Set(activities.flatMap((a) => (a.channelId ? [a.channelId] : [])))]
  const channels = await prismaClient.slackChannel.findMany({
    where: { channelId: { in: channelIds } },
    select: { channelId: true, name: true },
  })
  const names = new Map(channels.map((channel) => [channel.channelId, channel.name]))
  const row = rows[0] as UserRow

  return {
    user: { ...row, firstSeenAt: user.firstSeenAt.getTime() },
    defaultForKind: defaultMayTrack(user.kind, settings),
    trackingsStarted,
    activity: {
      total,
      page,
      size,
      rows: activities.map(
        (activity): ActivityRow => ({
          id: activity.id,
          kind: activity.kind,
          channel: activity.channelId ? { id: activity.channelId, name: names.get(activity.channelId) ?? null } : null,
          prUrl: activity.prUrl,
          detail: activity.detail,
          at: activity.createdAt.getTime(),
        })
      ),
    },
  }
}

/** `POST /admin/users/:id/tracking`. Null for someone who never used mitten. */
export async function setUserTracking(
  slackUserId: string,
  mayTrack: boolean | null,
  actor: AdminActor
): Promise<ActionResult | null> {
  const change = await setPersonMayTrack(slackUserId, mayTrack, actor)
  if (!change) return null
  const user = await prismaClient.slackUser.findUnique({ where: { slackUserId }, select: { name: true } })
  const who = user?.name ?? slackUserId
  const now = change.after ? "can track PRs" : "cannot track PRs"
  const how = mayTrack === null ? "Back to the default: " : ""
  const told = change.after && !change.before && change.wasRefused ? " They get a DM saying so." : ""
  const result = { ok: true, message: `${how}${who} ${now}.${told}` }
  await recordAudit(actor, {
    action: "set_user_tracking",
    target: who,
    ok: true,
    message: mayTrack === null ? `reset to default (${onOff(change.after)})` : onOff(mayTrack),
  })
  return result
}

/** The sidebar's counts: channels waiting for an admin, refused people with no switch yet. */
export async function accessCounts(): Promise<{ waitingChannels: number; refusedPeople: number }> {
  const [waitingChannels, refusedPeople] = await Promise.all([
    prismaClient.slackChannel.count({ where: { waiting: true, memberOfChannel: true } }),
    prismaClient.slackUser.count({ where: { refusedAt: { not: null }, mayTrack: null } }),
  ])
  return { waitingChannels, refusedPeople }
}

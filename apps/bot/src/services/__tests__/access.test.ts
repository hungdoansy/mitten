const mockSlackUser = { findUnique: jest.fn(), update: jest.fn(), updateMany: jest.fn() }
jest.mock("@/database/prisma", () => ({ prismaClient: { slackUser: mockSlackUser } }))
const mockSettings = jest.fn()
jest.mock("@/services/access-settings", () => ({ accessSettings: { get: () => mockSettings() } }))
const mockIsChannelOn = jest.fn()
jest.mock("@/services/channels", () => ({ isChannelOn: (...a: unknown[]) => mockIsChannelOn(...a) }))
jest.mock("@/services/redis", () => ({ redisService: { setnx: jest.fn(), del: jest.fn() } }))
const mockSeeUser = jest.fn()
const mockRecordActivity = jest.fn()
jest.mock("@/services/slack-users", () => ({
  ...jest.requireActual("@/services/slack-users"),
  seeUser: (...a: unknown[]) => mockSeeUser(...a),
  readSlackUser: async (client: { users: { info: (a: unknown) => Promise<{ user?: unknown }> } }, user: string) =>
    (await client.users.info({ user })).user,
  recordActivity: (...a: unknown[]) => mockRecordActivity(...a),
}))
jest.mock("@/services/slack/sender", () => ({ slackSender: { postEphemeral: jest.fn() } }))
const mockNotifyAdmins = jest.fn()
const mockTellPersonTurnedOn = jest.fn()
jest.mock("@/services/approvals", () => ({
  notifyAdmins: (...a: unknown[]) => mockNotifyAdmins(...a),
  approvalSettled: jest.fn(),
  tellPersonTurnedOn: (...a: unknown[]) => mockTellPersonTurnedOn(...a),
}))
jest.mock("@/utils/logger", () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }))

import { DEFAULT_ACCESS_SETTINGS } from "@mitten/wire"
import type { WebClient } from "@slack/web-api"

import { PERSON_OFF_TEXT } from "@/constants"
import {
  effectiveMayTrack,
  peekMayTrack,
  personAccess,
  recordRefusal,
  setPersonMayTrack,
  untrackLimit,
} from "@/services/access"
import { redisService } from "@/services/redis"
import { slackSender } from "@/services/slack/sender"

const setnx = redisService.setnx as jest.Mock
const postEphemeral = slackSender.postEphemeral as jest.Mock
const client = { users: { info: jest.fn() } } as unknown as WebClient & { users: { info: jest.Mock } }
const admin = { email: "a@x.com" }
const person = (over: Record<string, unknown> = {}) => ({
  slackUserId: "U1",
  kind: "MEMBER",
  mayTrack: null,
  refusedAt: null,
  ...over,
})

beforeEach(() => {
  mockNotifyAdmins.mockReset()
  mockTellPersonTurnedOn.mockReset()
  mockSettings.mockReset().mockResolvedValue(DEFAULT_ACCESS_SETTINGS)
  mockIsChannelOn.mockReset().mockResolvedValue(true)
  mockSeeUser.mockReset().mockResolvedValue(person())
  mockRecordActivity.mockReset()
  mockSlackUser.findUnique.mockReset().mockResolvedValue(null)
  mockSlackUser.update.mockReset().mockResolvedValue({})
  mockSlackUser.updateMany.mockReset().mockResolvedValue({ count: 1 })
  setnx.mockReset().mockResolvedValue(true)
  ;(redisService.del as jest.Mock).mockReset()
  postEphemeral.mockReset().mockResolvedValue(undefined)
  client.users.info.mockReset().mockResolvedValue({ user: { team_id: "T1" } })
})

describe("effectiveMayTrack", () => {
  it.each([
    ["MEMBER", true],
    ["GUEST", false],
    ["EXTERNAL", false],
  ] as const)("falls back to the default for a %s", (kind, expected) => {
    expect(effectiveMayTrack({ kind, mayTrack: null }, DEFAULT_ACCESS_SETTINGS)).toBe(expected)
  })

  it("lets a person's own switch beat the default, both ways", () => {
    expect(effectiveMayTrack({ kind: "GUEST", mayTrack: true }, DEFAULT_ACCESS_SETTINGS)).toBe(true)
    expect(effectiveMayTrack({ kind: "MEMBER", mayTrack: false }, DEFAULT_ACCESS_SETTINGS)).toBe(false)
  })

  it("follows a changed default for people without a switch", () => {
    const settings = { ...DEFAULT_ACCESS_SETTINGS, guestsMayTrack: true, membersMayTrack: false }
    expect(effectiveMayTrack({ kind: "GUEST", mayTrack: null }, settings)).toBe(true)
    expect(effectiveMayTrack({ kind: "MEMBER", mayTrack: null }, settings)).toBe(false)
  })
})

describe("personAccess", () => {
  it("refuses a guest by default", async () => {
    mockSeeUser.mockResolvedValue(person({ kind: "GUEST" }))
    expect(await personAccess(client, "U1")).toEqual({ ok: false, reason: "person_off" })
  })

  it("refuses as unknown when Slack cannot say who it is", async () => {
    mockSeeUser.mockRejectedValue(new Error("ratelimited"))
    expect(await personAccess(client, "U1")).toEqual({ ok: false, reason: "unknown" })
  })
})

describe("peekMayTrack", () => {
  it("answers for the Home tab without recording the person", async () => {
    client.users.info.mockResolvedValue({ user: { team_id: "T1", is_restricted: true } })
    expect(await peekMayTrack(client, "U1")).toBe(false)
    expect(mockSeeUser).not.toHaveBeenCalled()
  })

  it("uses the person's switch when an admin set one", async () => {
    client.users.info.mockResolvedValue({ user: { team_id: "T1", is_restricted: true } })
    mockSlackUser.findUnique.mockResolvedValue({ mayTrack: true })
    expect(await peekMayTrack(client, "U1")).toBe(true)
  })

  it("answers null when Slack cannot say", async () => {
    client.users.info.mockRejectedValue(new Error("ratelimited"))
    expect(await peekMayTrack(client, "U1")).toBeNull()
  })
})

describe("recordRefusal", () => {
  it("tells a person tracking is off for them once, and marks them refused", async () => {
    setnx.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    await recordRefusal(client, "C1", "U1", "person_off")
    await recordRefusal(client, "C1", "U1", "person_off")
    expect(postEphemeral).toHaveBeenCalledTimes(1)
    expect(postEphemeral).toHaveBeenCalledWith({ channel: "C1", user: "U1", text: PERSON_OFF_TEXT })
    expect(mockSlackUser.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { refusedAt: expect.any(Date) } })
    )
    expect(mockRecordActivity).toHaveBeenCalledWith("U1", "REFUSED", { channelId: "C1", detail: "person_off" })
  })

  it("tells the admins about a refused guest or someone from another organization, not a member", async () => {
    mockSlackUser.findUnique.mockResolvedValueOnce(person({ kind: "GUEST", name: "Ana" }))
    await recordRefusal(client, "C1", "U1", "person_off")
    expect(mockNotifyAdmins).toHaveBeenCalledWith({ kind: "person", slackUserId: "U1", name: "Ana", userKind: "GUEST" })
    mockNotifyAdmins.mockClear()
    mockSlackUser.findUnique.mockResolvedValueOnce(person({ kind: "MEMBER", mayTrack: false }))
    await recordRefusal(client, "C1", "U1", "person_off")
    expect(mockNotifyAdmins).not.toHaveBeenCalled()
  })

  it("records a refusal for an off channel without telling them about themselves or marking them", async () => {
    await recordRefusal(client, "C1", "U1", "channel_off")
    expect(mockSeeUser).toHaveBeenCalled()
    expect(postEphemeral).not.toHaveBeenCalled()
    expect(mockSlackUser.updateMany).not.toHaveBeenCalled()
  })
})

describe("untrackLimit", () => {
  it("covers everything for a person who may track in an on channel", async () => {
    expect(await untrackLimit(client, "C1", "U1")).toEqual({})
  })

  it("narrows to their own PRs in a channel that is off, without asking Slack who they are", async () => {
    mockIsChannelOn.mockResolvedValue(false)
    expect(await untrackLimit(client, "C1", "U1")).toEqual({ createdBy: "U1", why: "channel_off" })
    expect(mockSeeUser).not.toHaveBeenCalled()
  })

  it("narrows to their own PRs when tracking is off for them, or Slack cannot say", async () => {
    mockSeeUser.mockResolvedValueOnce(person({ mayTrack: false })).mockRejectedValueOnce(new Error("x"))
    expect(await untrackLimit(client, "C1", "U1")).toEqual({ createdBy: "U1", why: "person_off" })
    expect(await untrackLimit(client, "C1", "U1")).toEqual({ createdBy: "U1", why: "person_off" })
  })
})

describe("setPersonMayTrack", () => {
  it("answers null for someone who never used mitten", async () => {
    expect(await setPersonMayTrack("U9", true, admin)).toBeNull()
  })

  it("turns a refused guest on: clears the refusal and lets them be told again later", async () => {
    mockSlackUser.findUnique.mockResolvedValue(person({ kind: "GUEST", refusedAt: new Date() }))
    expect(await setPersonMayTrack("U1", true, admin)).toEqual({ before: false, after: true, wasRefused: true })
    expect(mockSlackUser.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ mayTrack: true, refusedAt: null }) })
    )
    expect(redisService.del).toHaveBeenCalledWith("user_off_noted:U1")
    expect(mockTellPersonTurnedOn).toHaveBeenCalledWith("U1")
  })

  it("DMs nobody turned on who was never refused: they never noticed a change", async () => {
    mockSlackUser.findUnique.mockResolvedValue(person({ kind: "GUEST" }))
    await setPersonMayTrack("U1", true, admin)
    expect(mockTellPersonTurnedOn).not.toHaveBeenCalled()
  })

  it("resets to the default, forgetting who set the switch", async () => {
    mockSlackUser.findUnique.mockResolvedValue(person({ kind: "GUEST", mayTrack: true }))
    expect(await setPersonMayTrack("U1", null, admin)).toEqual({ before: true, after: false, wasRefused: false })
    expect(mockSlackUser.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ mayTrack: null, mayTrackByEmail: null }) })
    )
    expect(redisService.del).not.toHaveBeenCalled()
  })

  it("records the change on the person's activity", async () => {
    mockSlackUser.findUnique.mockResolvedValue(person())
    await setPersonMayTrack("U1", false, admin)
    expect(mockRecordActivity).toHaveBeenCalledWith("U1", "SWITCH_CHANGED", { detail: "turned off by a@x.com" })
  })
})

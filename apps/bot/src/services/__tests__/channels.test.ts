const mockSlackChannel = {
  findUnique: jest.fn(),
  create: jest.fn(),
  update: jest.fn(),
  updateMany: jest.fn(),
  createMany: jest.fn(),
}
jest.mock("@/database/prisma", () => ({ prismaClient: { slackChannel: mockSlackChannel } }))
const mockSettings = jest.fn()
jest.mock("@/services/access-settings", () => ({ accessSettings: { get: () => mockSettings() } }))
jest.mock("@/services/redis", () => ({
  redisService: { setnx: jest.fn(), del: jest.fn(), scanKeys: jest.fn() },
}))
jest.mock("@/services/slack/sender", () => ({
  slackSender: { postEphemeral: jest.fn(), openDm: jest.fn(), post: jest.fn() },
}))
const mockNotifyAdmins = jest.fn()
const mockApprovalSettled = jest.fn()
jest.mock("@/services/approvals", () => ({
  notifyAdmins: (...a: unknown[]) => mockNotifyAdmins(...a),
  approvalSettled: (...a: unknown[]) => mockApprovalSettled(...a),
}))
const mockIsPaused = jest.fn()
jest.mock("@/services/pause", () => ({ pauseService: { isPaused: () => mockIsPaused() } }))
jest.mock("@/utils/logger", () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }))

import { DEFAULT_ACCESS_SETTINGS } from "@mitten/wire"
import type { WebClient } from "@slack/web-api"

import { CHANNEL_OFF_TEXT } from "@/constants"
import {
  channelJoined,
  channelSharingChanged,
  clearChannelCache,
  isChannelOn,
  noteChannelOff,
  noticeChannelFacts,
  setChannelOn,
  syncChannels,
} from "@/services/channels"
import { redisService } from "@/services/redis"
import { slackSender } from "@/services/slack/sender"

const setnx = redisService.setnx as jest.Mock
const postEphemeral = slackSender.postEphemeral as jest.Mock
const openDm = slackSender.openDm as jest.Mock
const post = slackSender.post as jest.Mock

const clientWith = (channel: Record<string, unknown>) =>
  ({
    conversations: { info: jest.fn().mockResolvedValue({ channel: { name: "design", ...channel } }) },
  }) as unknown as WebClient

const row = (over: Record<string, unknown> = {}) => ({ channelId: "C1", enabled: true, isShared: false, ...over })

beforeEach(() => {
  clearChannelCache()
  mockNotifyAdmins.mockReset()
  mockIsPaused.mockReset().mockResolvedValue(false)
  mockApprovalSettled.mockReset()
  for (const fn of Object.values(mockSlackChannel)) fn.mockReset().mockResolvedValue(null)
  mockSlackChannel.updateMany.mockResolvedValue({ count: 1 })
  mockSlackChannel.createMany.mockResolvedValue({ count: 0 })
  mockSettings.mockReset().mockResolvedValue(DEFAULT_ACCESS_SETTINGS)
  setnx.mockReset().mockResolvedValue(true)
  ;(redisService.scanKeys as jest.Mock).mockReset().mockResolvedValue([])
  ;(redisService.del as jest.Mock).mockReset().mockResolvedValue(true)
  postEphemeral.mockReset().mockResolvedValue(undefined)
  openDm.mockReset().mockResolvedValue("D1")
  post.mockReset().mockResolvedValue({})
})

const created = () => mockSlackChannel.create.mock.calls[0]?.[0]?.data

describe("isChannelOn", () => {
  it("treats a channel with no row as on: mitten was there before channels were recorded", async () => {
    expect(await isChannelOn("C1")).toBe(true)
  })

  it("reads an admin's off", async () => {
    mockSlackChannel.findUnique.mockResolvedValue({ enabled: false })
    expect(await isChannelOn("C1")).toBe(false)
  })

  it("treats an unreadable row as on rather than dropping every post", async () => {
    mockSlackChannel.findUnique.mockRejectedValue(new Error("db down"))
    expect(await isChannelOn("C1")).toBe(true)
  })
})

describe("channelJoined", () => {
  it("starts a new channel on by default, and tells nobody", async () => {
    expect(await channelJoined(clientWith({}), "C1", "U1")).toBe(false)
    expect(created()).toMatchObject({ enabled: true, waiting: false, isShared: false })
    expect(postEphemeral).not.toHaveBeenCalled()
    expect(mockNotifyAdmins).not.toHaveBeenCalled()
  })

  it("tells the admins about a channel that starts off", async () => {
    mockSettings.mockResolvedValue({ ...DEFAULT_ACCESS_SETTINGS, newChannelsOn: false })
    await channelJoined(clientWith({}), "C1", "U1")
    expect(mockNotifyAdmins).toHaveBeenCalledWith({
      kind: "channel",
      channelId: "C1",
      name: "design",
      isPrivate: false,
      why: "joined",
    })
  })

  it("starts it off and waiting when new channels start off, and tells the inviter in the channel", async () => {
    mockSettings.mockResolvedValue({ ...DEFAULT_ACCESS_SETTINGS, newChannelsOn: false })
    expect(await channelJoined(clientWith({}), "C1", "U1")).toBe(true)
    expect(created()).toMatchObject({ enabled: false, waiting: true })
    expect(postEphemeral).toHaveBeenCalledWith(
      expect.objectContaining({ channel: "C1", user: "U1", text: expect.stringContaining("#design") })
    )
  })

  it("starts a shared channel by the shared-channel default, which is off", async () => {
    expect(await channelJoined(clientWith({ is_ext_shared: true }), "C1", "U1")).toBe(true)
    expect(created()).toMatchObject({ enabled: false, isShared: true })
  })

  it("records a channel joined while paused, but tells the inviter nothing", async () => {
    mockSettings.mockResolvedValue({ ...DEFAULT_ACCESS_SETTINGS, newChannelsOn: false })
    mockIsPaused.mockResolvedValue(true)
    expect(await channelJoined(clientWith({}), "C1", "U1")).toBe(true)
    expect(created()).toMatchObject({ enabled: false, waiting: true })
    expect(postEphemeral).not.toHaveBeenCalled()
    expect(post).not.toHaveBeenCalled()
  })

  it("falls back to a DM when the inviter cannot be told in the channel", async () => {
    mockSettings.mockResolvedValue({ ...DEFAULT_ACCESS_SETTINGS, newChannelsOn: false })
    postEphemeral.mockRejectedValue(new Error("user_not_in_channel"))
    await channelJoined(clientWith({}), "C1", "U1")
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ channel: "D1" }))
  })

  it("keeps an admin's switch when mitten comes back to a channel", async () => {
    mockSettings.mockResolvedValue({ ...DEFAULT_ACCESS_SETTINGS, newChannelsOn: false })
    mockSlackChannel.findUnique.mockResolvedValue(row({ enabled: true }))
    expect(await channelJoined(clientWith({}), "C1", "U1")).toBe(false)
    expect(mockSlackChannel.create).not.toHaveBeenCalled()
    expect(mockSlackChannel.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.not.objectContaining({ enabled: expect.anything() }) })
    )
  })
})

describe("channelSharingChanged", () => {
  it("turns mitten off in a channel that became shared, whatever an admin set", async () => {
    mockSlackChannel.findUnique.mockResolvedValue(row({ enabled: true, isShared: false }))
    expect(await channelSharingChanged(clientWith({ is_ext_shared: true }), "C1")).toBe(true)
    expect(mockSlackChannel.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ enabled: false, waiting: true }) })
    )
    expect(mockNotifyAdmins).toHaveBeenCalledWith(expect.objectContaining({ channelId: "C1", why: "shared" }))
  })

  it("leaves a channel's switch alone when it stops being shared", async () => {
    mockSlackChannel.findUnique.mockResolvedValue(row({ enabled: false, isShared: true }))
    expect(await channelSharingChanged(clientWith({ is_ext_shared: false }), "C1")).toBe(false)
    expect(mockSlackChannel.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.not.objectContaining({ enabled: expect.anything() }) })
    )
  })
})

describe("noticeChannelFacts", () => {
  it("starts a channel joined without its event by the defaults, not as on", async () => {
    mockSettings.mockResolvedValue({ ...DEFAULT_ACCESS_SETTINGS, newChannelsOn: false })
    expect(await noticeChannelFacts("C1", { name: "x", isPrivate: false, isShared: false })).toBe(true)
    expect(created()).toMatchObject({ enabled: false, waiting: true })
  })

  it("turns off a channel Slack now shows as shared", async () => {
    mockSlackChannel.findUnique.mockResolvedValue(row({ enabled: true, isShared: false }))
    expect(await noticeChannelFacts("C1", { name: "x", isPrivate: false, isShared: true })).toBe(true)
  })

  it("never throws", async () => {
    mockSlackChannel.findUnique.mockRejectedValue(new Error("db down"))
    expect(await noticeChannelFacts("C1", { name: "x", isPrivate: false, isShared: true })).toBe(false)
  })
})

describe("setChannelOn", () => {
  it("is on at once on this process after an admin turns it on", async () => {
    mockSlackChannel.findUnique.mockResolvedValueOnce({ enabled: false })
    expect(await isChannelOn("C1")).toBe(false)
    await setChannelOn("C1", true, { email: "a@x.com" })
    mockSlackChannel.findUnique.mockResolvedValue({ enabled: true })
    expect(await isChannelOn("C1")).toBe(true)
  })

  it("lets everyone told it was off be told again next time", async () => {
    ;(redisService.scanKeys as jest.Mock).mockResolvedValue(["channel_off_noted:C1:U1"])
    await setChannelOn("C1", true, { email: "a@x.com" })
    expect(redisService.del).toHaveBeenCalledWith("channel_off_noted:C1:U1")
    expect(mockApprovalSettled).toHaveBeenCalledWith({ kind: "channel", channelId: "C1" })
  })

  it("answers null for a channel mitten has never been in", async () => {
    mockSlackChannel.updateMany.mockResolvedValue({ count: 0 })
    expect(await setChannelOn("C9", false, { email: "a@x.com" })).toBeNull()
  })
})

describe("noteChannelOff", () => {
  it("tells each person once per channel", async () => {
    setnx.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    await noteChannelOff("C1", "U1")
    await noteChannelOff("C1", "U1")
    expect(postEphemeral).toHaveBeenCalledTimes(1)
    expect(postEphemeral).toHaveBeenCalledWith({ channel: "C1", user: "U1", text: CHANNEL_OFF_TEXT })
  })

  it("does nothing more when Slack refuses the note", async () => {
    postEphemeral.mockRejectedValue(new Error("channel_not_found"))
    await expect(noteChannelOff("C1", "U1")).resolves.toBeUndefined()
  })
})

describe("syncChannels", () => {
  it("records every page of channels mitten is in as on, never touching ones already recorded", async () => {
    const conversations = jest
      .fn()
      .mockResolvedValueOnce({ channels: [{ id: "C1", name: "a" }], response_metadata: { next_cursor: "n" } })
      .mockResolvedValueOnce({ channels: [{ id: "C2", name: "b", is_private: true }], response_metadata: {} })
    await syncChannels({ users: { conversations } } as unknown as WebClient)
    expect(conversations).toHaveBeenCalledTimes(2)
    expect(conversations.mock.calls[1][0]).toMatchObject({ cursor: "n" })
    expect(mockSlackChannel.createMany).toHaveBeenLastCalledWith({
      data: [{ channelId: "C2", name: "b", isPrivate: true, isShared: false, enabled: true }],
      skipDuplicates: true,
    })
  })
})

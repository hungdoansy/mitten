const mockConsoleAdmin = { findMany: jest.fn() }
jest.mock("@/database/prisma", () => ({ prismaClient: { consoleAdmin: mockConsoleAdmin } }))
const mockSettings = jest.fn()
jest.mock("@/services/access-settings", () => ({ accessSettings: { get: () => mockSettings() } }))
jest.mock("@/services/redis", () => ({ redisService: { setnx: jest.fn(), del: jest.fn() } }))
const mockIsPaused = jest.fn()
jest.mock("@/services/pause", () => ({ pauseService: { isPaused: () => mockIsPaused() } }))
jest.mock("@/services/slack/sender", () => ({ slackSender: { openDm: jest.fn(), post: jest.fn() } }))
jest.mock("@/utils/logger", () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }))

import { DEFAULT_ACCESS_SETTINGS } from "@mitten/wire"

import { config } from "@/config"
import { PERSON_ON_TEXT } from "@/constants"
import { approvalText, notifyAdmins, tellPersonTurnedOn } from "@/services/approvals"
import { redisService } from "@/services/redis"
import { slackSender } from "@/services/slack/sender"

const setnx = redisService.setnx as jest.Mock
const openDm = slackSender.openDm as jest.Mock
const post = slackSender.post as jest.Mock
const guest = { kind: "person", slackUserId: "U1", name: "Ana", userKind: "GUEST" } as const
const original = { ...config.console }

beforeEach(() => {
  config.console.adminEmails = ["a@x.com", "b@x.com"]
  config.console.url = "https://console.example.com"
  mockSettings.mockReset().mockResolvedValue(DEFAULT_ACCESS_SETTINGS)
  mockIsPaused.mockReset().mockResolvedValue(false)
  mockConsoleAdmin.findMany.mockReset().mockResolvedValue([{ email: "a@x.com", slackUserId: "UA" }])
  setnx.mockReset().mockResolvedValue(true)
  openDm.mockReset().mockImplementation(async (user: string) => `D-${user}`)
  post.mockReset().mockResolvedValue({})
})
afterEach(() => {
  Object.assign(config.console, original)
})

describe("approvalText", () => {
  it("links a waiting channel in Slack and to the console's waiting channels", () => {
    expect(approvalText({ kind: "channel", channelId: "C1", name: "design", isPrivate: false, why: "joined" })).toBe(
      "mitten was invited to the public channel <#C1|design> and is waiting for an admin to turn it on. <https://console.example.com/channels?status=waiting|Review it in the mitten console>"
    )
  })

  it("says a channel is private, since an admin outside it sees only a placeholder", () => {
    expect(
      approvalText({ kind: "channel", channelId: "C1", name: "design", isPrivate: true, why: "joined" })
    ).toContain("invited to the private channel <#C1|design>")
  })

  it("says why a channel that became shared is off", () => {
    expect(approvalText({ kind: "channel", channelId: "C1", name: "acme", isPrivate: false, why: "shared" })).toMatch(
      /^The public channel <#C1\|acme> is now shared with another organization/
    )
  })

  it("links a channel by id alone when its name is unknown", () => {
    expect(approvalText({ kind: "channel", channelId: "C1", name: null, isPrivate: true, why: "joined" })).toContain(
      "the private channel <#C1> "
    )
  })

  it("names a refused person and links to their page", () => {
    expect(approvalText(guest)).toBe(
      "Ana (a guest) tried to track a PR and was refused. <https://console.example.com/users/U1|Review it in the mitten console>"
    )
  })

  it("carries no link when the console's URL is not configured", () => {
    config.console.url = ""
    expect(approvalText(guest)).toMatch(/Review it in the mitten console\.$/)
  })

  it("escapes a name, so a display name cannot ping the channel", () => {
    expect(approvalText({ ...guest, name: "<!channel>" })).not.toContain("<!channel>")
  })
})

describe("notifyAdmins", () => {
  it("DMs each admin still on the list whose Slack account mitten knows", async () => {
    await notifyAdmins(guest)
    expect(mockConsoleAdmin.findMany).toHaveBeenCalledWith({ where: { email: { in: ["a@x.com", "b@x.com"] } } })
    expect(post).toHaveBeenCalledTimes(1)
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ channel: "D-UA" }))
  })

  it("tells them once per subject", async () => {
    setnx.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    await notifyAdmins(guest)
    await notifyAdmins(guest)
    expect(post).toHaveBeenCalledTimes(1)
  })

  it("stays quiet when the setting is off", async () => {
    mockSettings.mockResolvedValue({ ...DEFAULT_ACCESS_SETTINGS, dmAdminsOnApproval: false })
    await notifyAdmins(guest)
    expect(setnx).not.toHaveBeenCalled()
    expect(post).not.toHaveBeenCalled()
  })

  it("stays quiet while mitten is paused, and tells them later rather than never", async () => {
    mockIsPaused.mockResolvedValue(true)
    await notifyAdmins(guest)
    expect(setnx).not.toHaveBeenCalled()
    expect(post).not.toHaveBeenCalled()
  })

  it("keeps going past an admin Slack will not DM", async () => {
    mockConsoleAdmin.findMany.mockResolvedValue([
      { email: "a@x.com", slackUserId: "UA" },
      { email: "b@x.com", slackUserId: "UB" },
    ])
    post.mockRejectedValueOnce(new Error("cannot_dm_bot"))
    await expect(notifyAdmins(guest)).resolves.toBeUndefined()
    expect(post).toHaveBeenCalledTimes(2)
  })
})

describe("tellPersonTurnedOn", () => {
  it("DMs the person that they can track now", async () => {
    await tellPersonTurnedOn("U1")
    expect(post).toHaveBeenCalledWith({ channel: "D-U1", text: PERSON_ON_TEXT, unfurl_links: false })
  })
})

jest.mock("@/services/slack/sender", () => ({
  slackSender: {
    post: (args: unknown) => mockClient.chat.postMessage(args as never),
    postEphemeral: (args: unknown) => mockClient.chat.postEphemeral(args as never),
    delete: (channel: string, ts: string) => mockClient.chat.delete({ channel, ts }),
  },
}))
const mockPrisma = {
  pRTracking: { findMany: jest.fn(), upsert: jest.fn() },
  accountLink: { findFirst: jest.fn() },
}
jest.mock("@/database/prisma", () => ({ prismaClient: mockPrisma }))
const mockOpenThreadParticipants = jest.fn()
jest.mock("@/services/cache", () => ({
  cacheService: {
    onPRTrackingChanged: jest.fn(),
    openThreadParticipants: (...args: unknown[]) => mockOpenThreadParticipants(...args),
  },
}))
jest.mock("@/services/slack", () => ({ slackService: { getBotUserId: () => "U_BOT" } }))
jest.mock("@/services/slack/untrack", () => ({ untrack: jest.fn() }))
const mockEnqueueNotice = jest.fn()
jest.mock("@/services/outbox", () => ({ enqueueNotice: (...args: unknown[]) => mockEnqueueNotice(...args) }))
jest.mock("@/utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))
const mockChannelOn = jest.fn()
const mockNoteChannelOff = jest.fn()
jest.mock("@/services/channels", () => ({
  ...jest.requireActual("@/services/channels"),
  isChannelOn: (...a: unknown[]) => mockChannelOn(...a),
  noteChannelOff: (...a: unknown[]) => mockNoteChannelOff(...a),
  noticeChannelFacts: jest.fn(),
  touchChannel: jest.fn(),
}))
const mockPersonAccess = jest.fn()
const mockRecordRefusal = jest.fn()
jest.mock("@/services/access", () => ({
  personAccess: (...a: unknown[]) => mockPersonAccess(...a),
  recordRefusal: (...a: unknown[]) => mockRecordRefusal(...a),
  untrackLimit: jest.fn(),
}))
const mockRecordActivity = jest.fn()
jest.mock("@/services/slack-users", () => ({ recordActivity: (...a: unknown[]) => mockRecordActivity(...a) }))
const mockNudge = jest.fn()
jest.mock("@/services/slack/link-nudge", () => ({ nudgeUnlinkedPoster: (...args: unknown[]) => mockNudge(...args) }))
const mockGetPr = jest.fn()
jest.mock("@/providers/registry", () => {
  const { matchGithubPrUrls } = jest.requireActual("@/providers/github/urls")
  return {
    matchAll: (text: string) => matchGithubPrUrls(text, "github.com"),
    enabledAdapters: () => [{ host: "github.com" }],
    adapterFor: () => ({ getPr: mockGetPr }),
  }
})

import type { WebClient } from "@slack/web-api"

import { handleReviewMessage } from "@/services/slack/handlers/pr-tracking"
import { NOTICE_KIND } from "@/services/outbox/types"

const postMessage = jest.fn()
const mockClient = {
  chat: { postMessage, postEphemeral: jest.fn(), delete: jest.fn() },
  conversations: { info: jest.fn() },
  users: { info: jest.fn() },
} as unknown as WebClient
const channelInfo = mockClient.conversations.info as jest.Mock
const usersInfo = mockClient.users.info as jest.Mock

const message = (text: string) => ({ text, channel: "C1", user: "U1", ts: "100.1" })
const ack = () => {
  expect(mockEnqueueNotice).toHaveBeenCalledTimes(1)
  return mockEnqueueNotice.mock.calls[0][0]
}

beforeEach(() => {
  mockChannelOn.mockReset().mockResolvedValue(true)
  mockNoteChannelOff.mockReset()
  mockPersonAccess.mockReset().mockResolvedValue({ ok: true })
  mockRecordRefusal.mockReset()
  mockRecordActivity.mockReset()
  mockPrisma.pRTracking.findMany.mockReset().mockResolvedValue([])
  mockPrisma.pRTracking.upsert.mockReset().mockResolvedValue({})
  mockPrisma.accountLink.findFirst.mockReset().mockResolvedValue(null)
  mockNudge.mockReset()
  mockOpenThreadParticipants.mockReset()
  mockEnqueueNotice.mockReset().mockResolvedValue(undefined)
  mockGetPr.mockReset().mockResolvedValue(null)
  postMessage.mockReset().mockResolvedValue({ ok: true, ts: "200.2", message: { thread_ts: "100.1" } })
  channelInfo.mockReset().mockResolvedValue({ channel: { name: "eng" } })
  usersInfo.mockReset().mockResolvedValue({ user: { id: "U1" } })
  ;(mockClient.chat.postEphemeral as jest.Mock).mockClear()
})

describe("handleReviewMessage: links per message", () => {
  it("tracks at most 10 PRs from one message, and says how many it left out", async () => {
    const links = Array.from({ length: 12 }, (_, i) => `https://github.com/acme/api/pull/${i + 1}`).join(" ")
    await handleReviewMessage(message(`review ${links}`), mockClient)
    expect(mockPrisma.pRTracking.upsert).toHaveBeenCalledTimes(10)
    expect(mockGetPr).toHaveBeenCalledTimes(10)
    expect(mockClient.chat.postEphemeral).toHaveBeenCalledWith(
      expect.objectContaining({ user: "U1", text: expect.stringContaining("2 more were left out") })
    )
  })
})

describe("handleReviewMessage: who may track", () => {
  const refused = (text: RegExp) => {
    expect(mockPrisma.pRTracking.upsert).not.toHaveBeenCalled()
    expect(mockEnqueueNotice).not.toHaveBeenCalled()
    expect(mockClient.chat.postEphemeral).toHaveBeenCalledWith(
      expect.objectContaining({ channel: "C1", user: "U1", text: expect.stringMatching(text) })
    )
  }

  it("tracks nothing in a channel mitten is off in, and leaves the once-only note to the channel service", async () => {
    mockChannelOn.mockResolvedValue(false)
    await handleReviewMessage(message("review https://github.com/acme/api/pull/1"), mockClient)
    expect(mockPrisma.pRTracking.upsert).not.toHaveBeenCalled()
    expect(mockEnqueueNotice).not.toHaveBeenCalled()
    expect(mockNoteChannelOff).toHaveBeenCalledWith("C1", "U1")
  })

  it("tracks nothing for a person tracking is off for, and leaves telling them to the refusal", async () => {
    mockPersonAccess.mockResolvedValue({ ok: false, reason: "person_off" })
    await handleReviewMessage(message("review https://github.com/acme/api/pull/12"), mockClient)
    expect(mockPrisma.pRTracking.upsert).not.toHaveBeenCalled()
    expect(mockEnqueueNotice).not.toHaveBeenCalled()
    expect(mockRecordRefusal).toHaveBeenCalledWith(mockClient, "C1", "U1", "person_off")
  })

  it("tracks in a shared channel an admin turned on: the channel switch decides, not the sharing", async () => {
    channelInfo.mockResolvedValue({ channel: { name: "eng", is_ext_shared: true } })
    await handleReviewMessage(message("review https://github.com/acme/api/pull/12"), mockClient)
    expect(mockPrisma.pRTracking.upsert).toHaveBeenCalledTimes(1)
  })

  it("fails closed when Slack cannot say who asked", async () => {
    mockPersonAccess.mockResolvedValue({ ok: false, reason: "unknown" })
    await handleReviewMessage(message("review https://github.com/acme/api/pull/12"), mockClient)
    refused(/try again/)
  })

  it("fails closed when Slack cannot say what the channel is", async () => {
    channelInfo.mockRejectedValue(new Error("ratelimited"))
    await handleReviewMessage(message("review https://github.com/acme/api/pull/12"), mockClient)
    refused(/try again/)
  })

  it("checks whoever used the shortcut, not the message's author", async () => {
    await handleReviewMessage(
      { ...message("review https://github.com/acme/api/pull/12"), requester: "U_SHORTCUT" },
      mockClient
    )
    expect(mockPersonAccess).toHaveBeenCalledWith(mockClient, "U_SHORTCUT")
  })

  it("records each PR tracked on the requester's activity", async () => {
    await handleReviewMessage(message("review https://github.com/acme/api/pull/12"), mockClient)
    expect(mockRecordActivity).toHaveBeenCalledWith("U1", "TRACKED", {
      channelId: "C1",
      prUrl: "https://github.com/acme/api/pull/12",
    })
  })
})

describe("handleReviewMessage", () => {
  it("tracks two spellings of one PR as one row", async () => {
    await handleReviewMessage(
      message("review https://github.com/Acme/API/pull/12 and https://github.com/acme/api/pull/12/files"),
      mockClient
    )
    expect(mockPrisma.pRTracking.upsert).toHaveBeenCalledTimes(1)
    expect(mockPrisma.pRTracking.upsert.mock.calls[0][0].create).toEqual(
      expect.objectContaining({ provider: "GITHUB", host: "github.com", repoPath: "acme/api", number: 12 })
    )
  })

  it("tracks a PR posted by someone with no linked account, and nudges them", async () => {
    const ephemeral = mockClient.chat.postEphemeral as jest.Mock
    ephemeral.mockClear()
    await handleReviewMessage(message("review https://github.com/acme/api/pull/12"), mockClient)

    expect(mockPrisma.pRTracking.upsert).toHaveBeenCalledTimes(1)
    expect(ephemeral).not.toHaveBeenCalled() // no "please link" gate
    expect(mockNudge).toHaveBeenCalledWith("C1", "U1", ["github"])
  })

  it("queues the ack with each PR's title, and posts nothing itself", async () => {
    mockGetPr.mockResolvedValue({ title: "Fix login" })
    await handleReviewMessage(message("review https://github.com/acme/api/pull/12"), mockClient)
    expect(ack().notice).toEqual({
      kind: NOTICE_KIND.TRACKED,
      lines: [{ ref: expect.objectContaining({ repoPath: "acme/api", number: 12 }), title: "Fix login" }],
    })
    expect(ack().key).toMatch(/^tracked:C1:100\.1:/)
    expect(postMessage).not.toHaveBeenCalled()
  })

  it("still tracks a PR the host cannot read, with no title in the ack", async () => {
    mockGetPr.mockRejectedValue(new Error("network down"))
    await handleReviewMessage(message("review https://github.com/acme/api/pull/12"), mockClient)
    expect(ack().notice.lines[0].title).toBeNull()
    expect(mockPrisma.pRTracking.upsert).toHaveBeenCalledTimes(1)
  })

  it("saves the trackings before queueing the ack, so the outbox can stop them if the thread is gone", async () => {
    let savedFirst = false
    mockEnqueueNotice.mockImplementation(async () => {
      savedFirst = mockPrisma.pRTracking.upsert.mock.calls.length > 0
    })
    await handleReviewMessage(message("review https://github.com/acme/api/pull/12"), mockClient)
    expect(savedFirst).toBe(true)
  })

  it("keeps the tracking when the ack cannot be queued", async () => {
    mockEnqueueNotice.mockRejectedValue(new Error("redis down"))
    await handleReviewMessage(message("review https://github.com/acme/api/pull/12"), mockClient)
    expect(mockPrisma.pRTracking.upsert).toHaveBeenCalledTimes(1)
    expect(mockNudge).toHaveBeenCalled()
  })

  it("queues no ack when every PR is already tracked on the message", async () => {
    mockPrisma.pRTracking.findMany.mockResolvedValue([
      {
        provider: "GITHUB",
        host: "github.com",
        repoPath: "acme/api",
        number: 12,
        url: "https://github.com/acme/api/pull/12",
        threadTs: "100.1",
      },
    ])
    await handleReviewMessage(message("review https://github.com/acme/api/pull/12"), mockClient)
    expect(mockEnqueueNotice).not.toHaveBeenCalled()
    expect(mockPrisma.pRTracking.upsert).not.toHaveBeenCalled()
  })

  it("starts recording who joins a newly tracked thread", async () => {
    await handleReviewMessage(message("review https://github.com/acme/api/pull/12"), mockClient)
    expect(mockOpenThreadParticipants).toHaveBeenCalledWith("C1", "100.1")
  })

  it("leaves a thread tracked before alone when a PR is added to it", async () => {
    mockPrisma.pRTracking.findMany.mockResolvedValue([
      {
        provider: "GITHUB",
        host: "github.com",
        repoPath: "acme/api",
        number: 11,
        url: "https://github.com/acme/api/pull/11",
        threadTs: "150.5",
      },
    ])
    await handleReviewMessage(message("review https://github.com/acme/api/pull/12"), mockClient)
    expect(mockPrisma.pRTracking.upsert).toHaveBeenCalledTimes(1)
    expect(mockOpenThreadParticipants).not.toHaveBeenCalled()
  })

  it("threads on the message itself, not on the confirmation", async () => {
    await handleReviewMessage(message("review https://github.com/acme/api/pull/12"), mockClient)
    expect(ack().threadTs).toBe("100.1")
    expect(mockPrisma.pRTracking.upsert.mock.calls[0][0].create.threadTs).toBe("100.1")
  })

  it("threads on the root when the tracked message is itself a reply", async () => {
    await handleReviewMessage(
      { ...message("review https://github.com/acme/api/pull/12"), thread_ts: "90.9" },
      mockClient
    )
    expect(ack().threadTs).toBe("90.9")
    expect(mockPrisma.pRTracking.upsert.mock.calls[0][0].create.threadTs).toBe("90.9")
  })
})

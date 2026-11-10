const mockSender = { post: jest.fn() }
jest.mock("@/services/slack/sender", () => ({ slackSender: mockSender }))
const mockEnqueueNotice = jest.fn()
jest.mock("@/services/outbox", () => ({ enqueueNotice: (...args: unknown[]) => mockEnqueueNotice(...args) }))
const mockPrisma = { pRTracking: { findMany: jest.fn(), updateMany: jest.fn(), update: jest.fn() } }
jest.mock("@/database/prisma", () => ({ prismaClient: mockPrisma }))
jest.mock("@/services/cache", () => ({ cacheService: { onPRTrackingChanged: jest.fn() } }))
jest.mock("@/utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

import { untrack } from "@/services/slack/untrack"
import { NOTICE_KIND } from "@/services/outbox/types"

const queued = () => mockEnqueueNotice.mock.calls.map(([job]) => job)

const tracking = {
  provider: "GITHUB",
  host: "github.com",
  repoPath: "acme/api",
  number: 7,
  url: "https://github.com/acme/api/pull/7",
  channelId: "C1",
  threadTs: "100.1",
}

beforeEach(() => {
  mockPrisma.pRTracking.findMany.mockReset().mockResolvedValue([])
  mockPrisma.pRTracking.updateMany.mockReset().mockResolvedValue({ count: 0 })
  mockPrisma.pRTracking.update.mockReset().mockResolvedValue({})
  mockEnqueueNotice.mockReset().mockResolvedValue(undefined)
  mockSender.post.mockReset()
})

const SLACK = { slackUserId: "U1", source: "slack" } as const
const CONSOLE = { slackUserId: "U9", source: "console" } as const

describe("untrack", () => {
  it("matches only the message itself for the shortcut scope", async () => {
    await untrack({ channelId: "C1", messageTs: "200.2" }, SLACK)
    expect(mockPrisma.pRTracking.findMany).toHaveBeenCalledWith({
      where: { channelId: "C1", messageTs: "200.2", trackingStatus: "TRACKING" },
    })
  })

  it("matches the root message or the thread for the command scope", async () => {
    await untrack({ channelId: "C1", threadTs: "100.1" }, SLACK)
    expect(mockPrisma.pRTracking.findMany).toHaveBeenCalledWith({
      where: {
        channelId: "C1",
        trackingStatus: "TRACKING",
        OR: [{ messageTs: "100.1" }, { threadTs: "100.1" }],
      },
    })
  })

  it("queues nothing and stops nothing when nothing is tracked", async () => {
    expect(await untrack({ channelId: "C1", threadTs: "100.1" }, SLACK)).toBe(0)
    expect(mockPrisma.pRTracking.updateMany).not.toHaveBeenCalled()
    expect(mockEnqueueNotice).not.toHaveBeenCalled()
  })

  it("stops the trackings now and queues the confirmation in their thread, posting nothing itself", async () => {
    mockPrisma.pRTracking.findMany.mockResolvedValue([{ ...tracking, id: 5 }])
    expect(await untrack({ channelId: "C1", messageTs: "200.2" }, SLACK)).toBe(1)
    expect(mockPrisma.pRTracking.updateMany).toHaveBeenCalled()
    expect(queued()).toEqual([
      expect.objectContaining({
        channelId: "C1",
        threadTs: "100.1",
        key: expect.stringMatching(/^untracked:C1:100\.1:/),
        notice: {
          kind: NOTICE_KIND.UNTRACKED,
          prs: [{ kind: "github", url: tracking.url, repoPath: "acme/api", number: 7 }],
          actor: SLACK,
        },
      }),
    ])
    expect(mockSender.post).not.toHaveBeenCalled()
  })

  it("matches the console's ids, still-tracking only", async () => {
    await untrack({ trackingIds: [3, 4] }, CONSOLE)
    expect(mockPrisma.pRTracking.findMany).toHaveBeenCalledWith({
      where: { id: { in: [3, 4] }, trackingStatus: "TRACKING" },
    })
  })

  it("queues one confirmation per thread, carrying the console as the source", async () => {
    mockPrisma.pRTracking.findMany.mockResolvedValue([
      { ...tracking, id: 1, channelId: "C1" },
      { ...tracking, id: 2, number: 8, channelId: "C1" },
      { ...tracking, id: 3, channelId: "C2", threadTs: null, messageTs: "300.3" },
    ])
    expect(await untrack({ trackingIds: [1, 2, 3] }, CONSOLE)).toBe(3)
    expect(queued().map((job) => [job.channelId, job.threadTs, job.notice.prs.length, job.notice.actor])).toEqual([
      ["C1", "100.1", 2, CONSOLE],
      ["C2", "300.3", 1, CONSOLE],
    ])
  })

  it("keys each confirmation apart, so a later untrack of the same PRs is not taken for a repeat", async () => {
    mockPrisma.pRTracking.findMany.mockResolvedValue([{ ...tracking, id: 5 }])
    const now = jest.spyOn(Date, "now").mockReturnValueOnce(1000).mockReturnValueOnce(2000)
    try {
      await untrack({ channelId: "C1", threadTs: "100.1" }, SLACK)
      await untrack({ channelId: "C1", threadTs: "100.1" }, SLACK)
    } finally {
      now.mockRestore()
    }
    expect(new Set(queued().map((job) => job.key)).size).toBe(2)
  })

  it("keeps the stop when the confirmation cannot be queued", async () => {
    mockPrisma.pRTracking.findMany.mockResolvedValue([tracking])
    mockEnqueueNotice.mockRejectedValue(new Error("redis down"))
    expect(await untrack({ channelId: "C1", threadTs: "100.1" }, SLACK)).toBe(1)
    expect(mockPrisma.pRTracking.updateMany).toHaveBeenCalled()
  })
})

const mockDb = { findMany: jest.fn(), count: jest.fn() }
const mockRawClient = { del: jest.fn(), keys: jest.fn() }

jest.mock("@/database/prisma", () => ({ prismaClient: { pRTracking: mockDb }, prismaService: {} }))
jest.mock("@/services/redis", () => ({
  redisService: {
    get: jest.fn(),
    getStrict: jest.fn(),
    getJSON: jest.fn(),
    set: jest.fn(),
    setJSON: jest.fn(),
    setnxStrict: jest.fn(),
    delIfEqual: jest.fn(),
    scanKeys: jest.fn(),
    getClient: () => mockRawClient,
  },
}))

import { cacheService } from "@/services/cache"
import { redisService } from "@/services/redis"

const redisMethods = ["get", "getStrict", "getJSON", "set", "setJSON", "setnxStrict", "delIfEqual", "scanKeys"] as const
const redis = redisService as unknown as Record<(typeof redisMethods)[number], jest.Mock>

const ref = { kind: "github" as const, host: "github.com", repoPath: "acme/api", number: 7, url: "https://x/7" }
const prefix = "tracked_prs:github:github.com:acme/api:7"

/** A row the way Prisma returns it: unset optional columns are null. */
function dbRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 3,
    provider: "GITHUB",
    host: "github.com",
    repoPath: "acme/api",
    number: 7,
    url: ref.url,
    channelId: "C9",
    channelName: null,
    messageTs: null,
    threadTs: null,
    trackingStatus: "TRACKING",
    createdByUserId: null,
    createdAt: new Date("2026-09-01T00:00:00Z"),
    updatedAt: new Date("2026-09-02T00:00:00Z"),
    ...overrides,
  }
}

beforeEach(() => {
  // Implementations outlive a test under clearMocks, so every mock starts from a known answer.
  for (const mock of [...redisMethods.map((m) => redis[m]), mockDb.findMany, mockDb.count, mockRawClient.del])
    mock.mockReset()
  redis.get.mockResolvedValue(null)
  redis.getJSON.mockResolvedValue(null)
  redis.setJSON.mockResolvedValue(true)
  redis.scanKeys.mockResolvedValue([])
  mockDb.findMany.mockResolvedValue([])
})

describe("getTrackedPRs", () => {
  it("reads under the current version stamp, so moving the stamp strands older entries", async () => {
    redis.get.mockResolvedValue("1700")
    await cacheService.getTrackedPRs(ref)
    expect(redis.get).toHaveBeenCalledWith("cache_version:tracked_prs")
    expect(redis.getJSON).toHaveBeenCalledWith(`${prefix}:1700`)
  })

  it.each([
    ["is unset", () => redis.get.mockResolvedValue(null)],
    ["cannot be read", () => redis.get.mockRejectedValue(new Error("down"))],
  ])("uses version 0 when the stamp %s, never NaN", async (_case, arrange) => {
    // A NaN key would miss on every read and write somewhere new each time: a silently dead cache.
    arrange()
    await cacheService.getTrackedPRs(ref)
    expect(redis.getJSON).toHaveBeenCalledWith(`${prefix}:0`)
  })

  it("answers from the cache without a query", async () => {
    redis.getJSON.mockResolvedValue([{ id: 3 }])
    await expect(cacheService.getTrackedPRs(ref)).resolves.toEqual([{ id: 3 }])
    expect(mockDb.findMany).not.toHaveBeenCalled()
  })

  it("on a miss asks only for this PR's rows that are still TRACKING", async () => {
    // A paused or stopped row slipping through would post into a thread someone silenced.
    await cacheService.getTrackedPRs(ref)
    expect(mockDb.findMany.mock.calls[0]![0].where).toEqual({
      provider: "GITHUB",
      host: "github.com",
      repoPath: "acme/api",
      number: 7,
      trackingStatus: "TRACKING",
    })
  })

  it("caches what it loaded for five minutes", async () => {
    mockDb.findMany.mockResolvedValue([dbRow()])
    await cacheService.getTrackedPRs(ref)
    expect(redis.setJSON).toHaveBeenCalledWith(`${prefix}:0`, expect.any(Array), 300)
  })

  it("gives the provider as the adapter kind and leaves empty columns out", async () => {
    mockDb.findMany.mockResolvedValue([dbRow()])
    const [tracked] = await cacheService.getTrackedPRs(ref)
    expect(tracked).toMatchObject({ provider: "github", channelId: "C9" })
    for (const column of ["channelName", "messageTs", "threadTs", "createdByUserId"] as const) {
      expect(tracked![column]).toBeUndefined()
    }
  })

  it("hands out the same values on the second read, served from what the first one cached", async () => {
    mockDb.findMany.mockResolvedValue([dbRow({ channelName: "eng" })])
    const [first] = await cacheService.getTrackedPRs(ref)

    // Redis gives back JSON, so replay the cached value through a JSON round trip.
    redis.getJSON.mockResolvedValue(JSON.parse(JSON.stringify(redis.setJSON.mock.calls[0]![1])))
    const [second] = await cacheService.getTrackedPRs(ref)

    expect(second!.threadTs).toBe(first!.threadTs)
    expect(second!.messageTs).toBe(first!.messageTs)
    expect(second!.channelName).toBe("eng")
  })

  it("rethrows a database failure so the webhook job is retried, not finished as untracked", async () => {
    mockDb.findMany.mockRejectedValue(new Error("connection terminated"))
    await expect(cacheService.getTrackedPRs(ref)).rejects.toThrow("connection terminated")
  })
})

describe("countTrackedInThread", () => {
  it("counts the thread's TRACKING rows", async () => {
    mockDb.count.mockResolvedValue(3)
    await expect(cacheService.countTrackedInThread("C9", "5.5")).resolves.toBe(3)
    expect(mockDb.count).toHaveBeenCalledWith({
      where: { channelId: "C9", messageTs: "5.5", trackingStatus: "TRACKING" },
    })
  })

  it("answers 1 when the count fails, which only drops the PR label from the post", async () => {
    mockDb.count.mockRejectedValue(new Error("connection terminated"))
    await expect(cacheService.countTrackedInThread("C9", "5.5")).resolves.toBe(1)
  })

  it("answers 1 without asking when there is no message ts", async () => {
    await expect(cacheService.countTrackedInThread("C9", undefined)).resolves.toBe(1)
    expect(mockDb.count).not.toHaveBeenCalled()
  })
})

describe("delivery lock", () => {
  it("takes the lease with one SET NX EX for 30 seconds and returns its token", async () => {
    redis.setnxStrict.mockResolvedValue(true)
    const token = await cacheService.acquireDeliveryLock("github:d1:C9:3")
    expect(token).toEqual(expect.any(String))
    expect(redis.setnxStrict).toHaveBeenCalledWith("delivery_lock:github:d1:C9:3", token, 30)
  })

  it("returns null while another worker holds it", async () => {
    redis.setnxStrict.mockResolvedValue(false)
    await expect(cacheService.acquireDeliveryLock("github:d1:C9:3")).resolves.toBeNull()
  })

  it("still returns a token when Redis fails, so the send is not dropped", async () => {
    redis.setnxStrict.mockRejectedValue(new Error("down"))
    await expect(cacheService.acquireDeliveryLock("github:d1:C9:3")).resolves.toEqual(expect.any(String))
  })

  it("releases by compare-and-delete on the caller's token", async () => {
    await cacheService.releaseDeliveryLock("github:d1:C9:3", "tok-9")
    expect(redis.delIfEqual).toHaveBeenCalledWith("delivery_lock:github:d1:C9:3", "tok-9")
  })
})

describe("delivered marker", () => {
  it.each([
    ["1", true],
    [null, false],
  ])("reads marker %p as delivered=%p", async (stored, expected) => {
    redis.getStrict.mockResolvedValue(stored)
    await expect(cacheService.isDelivered("github:d1:C9:3")).resolves.toBe(expected)
    expect(redis.getStrict).toHaveBeenCalledWith("delivered:github:d1:C9:3")
  })

  it("counts an unreadable marker as not delivered, so the send goes ahead", async () => {
    redis.getStrict.mockRejectedValue(new Error("timeout"))
    await expect(cacheService.isDelivered("github:d1:C9:3")).resolves.toBe(false)
  })

  it("writes the marker for a day", async () => {
    await cacheService.markDelivered("github:d1:C9:3")
    expect(redis.set).toHaveBeenCalledWith("delivered:github:d1:C9:3", "1", 86400)
  })
})

describe("invalidateTrackedPRs", () => {
  it("moves the version stamp first, so readers miss straight away", async () => {
    await cacheService.invalidateTrackedPRs(ref)
    expect(redis.set).toHaveBeenCalledWith("cache_version:tracked_prs", expect.any(String), 3600)
  })

  it("finds this PR's old entries with SCAN and deletes them in one call", async () => {
    redis.scanKeys.mockResolvedValue([`${prefix}:1`, `${prefix}:2`])
    await cacheService.invalidateTrackedPRs(ref)
    expect(redis.scanKeys).toHaveBeenCalledWith(`${prefix}:*`)
    expect(mockRawClient.keys).not.toHaveBeenCalled()
    expect(mockRawClient.del.mock.calls).toEqual([[`${prefix}:1`, `${prefix}:2`]])
  })

  it("sends no DEL when nothing matched, since DEL without keys is an error", async () => {
    await cacheService.invalidateTrackedPRs(ref)
    expect(mockRawClient.del).not.toHaveBeenCalled()
  })

  it("swallows a SCAN failure: clearing old entries is best effort", async () => {
    redis.scanKeys.mockRejectedValue(new Error("down"))
    await expect(cacheService.invalidateTrackedPRs(ref)).resolves.toBeUndefined()
    expect(mockRawClient.del).not.toHaveBeenCalled()
  })
})

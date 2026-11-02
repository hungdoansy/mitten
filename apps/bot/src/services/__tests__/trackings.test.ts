const mockPrisma = { pRTracking: { findMany: jest.fn(), updateMany: jest.fn(), update: jest.fn() } }
jest.mock("@/database/prisma", () => ({ prismaClient: mockPrisma }))
jest.mock("@/services/cache", () => ({ cacheService: { onPRTrackingChanged: jest.fn() } }))
jest.mock("@/utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

import { onMessageDeleted, stopTrackingsInGoneThread, trackingWhere } from "@/services/trackings"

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
})

describe("stopTrackingsInGoneThread", () => {
  it("stops the thread's trackings", async () => {
    mockPrisma.pRTracking.findMany.mockResolvedValue([tracking])
    await expect(stopTrackingsInGoneThread("C1", "100.1")).resolves.toBe(1)
    expect(mockPrisma.pRTracking.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ trackingStatus: "STOPPED" }) })
    )
  })
})

describe("onMessageDeleted", () => {
  it("stops the trackings of a deleted root message", async () => {
    mockPrisma.pRTracking.findMany.mockResolvedValueOnce([{ ...tracking, messageTs: "90.0" }])
    await onMessageDeleted("C1", "90.0")
    expect(mockPrisma.pRTracking.findMany).toHaveBeenCalledWith({
      where: { channelId: "C1", messageTs: "90.0", trackingStatus: "TRACKING" },
    })
    expect(mockPrisma.pRTracking.updateMany).toHaveBeenCalledTimes(1)
    expect(mockPrisma.pRTracking.update).not.toHaveBeenCalled()
  })

  it("moves trackings anchored on a deleted reply to their root", async () => {
    mockPrisma.pRTracking.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ ...tracking, id: 4, messageTs: "90.0" }])
    await onMessageDeleted("C1", "100.1")
    expect(mockPrisma.pRTracking.updateMany).not.toHaveBeenCalled()
    expect(mockPrisma.pRTracking.update).toHaveBeenCalledWith({ where: { id: 4 }, data: { threadTs: "90.0" } })
  })

  it("does nothing for a message nothing tracks", async () => {
    await onMessageDeleted("C1", "555.5")
    expect(mockPrisma.pRTracking.updateMany).not.toHaveBeenCalled()
    expect(mockPrisma.pRTracking.update).not.toHaveBeenCalled()
  })
})

describe("trackingWhere", () => {
  it("narrows a thread untrack to what one person started, when asked to", () => {
    expect(trackingWhere({ channelId: "C1", threadTs: "1.1", createdBy: "U1" })).toMatchObject({
      createdByUserId: "U1",
    })
    expect(trackingWhere({ channelId: "C1", messageTs: "1.1", createdBy: "U1" })).toMatchObject({
      createdByUserId: "U1",
    })
  })

  it("covers everyone's trackings when not narrowed", () => {
    expect(trackingWhere({ channelId: "C1", threadTs: "1.1" })).not.toHaveProperty("createdByUserId")
  })
})

const mockUpsert = jest.fn()
jest.mock("@/database/prisma", () => ({ prismaClient: { messageDelivery: { upsert: mockUpsert } } }))
jest.mock("@/utils/logger", () => ({ logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn() } }))

import { type DeliveryRecord, recordDelivery, trackingIdFromMessageKey } from "@/services/deliveries"

const base: Omit<DeliveryRecord, "outcome"> = {
  provider: "gitlab",
  deliveryId: "d1",
  trackingId: 7,
  eventType: "merged",
  providerEventId: "e1",
  channelId: "C1",
  threadTs: "5.5",
}

describe("recordDelivery", () => {
  beforeEach(() => mockUpsert.mockReset().mockResolvedValue({}))

  it("keys the row on provider, delivery and tracking", async () => {
    await recordDelivery({ ...base, outcome: { status: "DELIVERED", slackMessageTs: "1.2" } })
    expect(mockUpsert.mock.calls[0][0].where).toEqual({
      provider_deliveryId_trackingId: { provider: "GITLAB", deliveryId: "d1", trackingId: 7 },
    })
  })

  it("flips a row to delivered and clears the error from an earlier attempt", async () => {
    await recordDelivery({ ...base, outcome: { status: "DELIVERED", slackMessageTs: "1.2" } })
    expect(mockUpsert.mock.calls[0][0].update).toEqual({
      deliveryStatus: "DELIVERED",
      slackMessageTs: "1.2",
      errorMessage: null,
    })
  })

  it("counts a failed attempt as a retry on an existing row", async () => {
    await recordDelivery({ ...base, outcome: { status: "FAILED", errorMessage: "ratelimited" } })
    const { create, update } = mockUpsert.mock.calls[0][0]
    expect(create).toEqual(expect.objectContaining({ deliveryStatus: "FAILED", errorMessage: "ratelimited" }))
    expect(create).not.toHaveProperty("retryCount")
    expect(update).toEqual(expect.objectContaining({ errorMessage: "ratelimited", retryCount: { increment: 1 } }))
  })

  it("swallows a database failure: the record never gates the post", async () => {
    mockUpsert.mockRejectedValue(new Error("db down"))
    await expect(recordDelivery({ ...base, outcome: { status: "DELIVERED" } })).resolves.toBeUndefined()
  })
})

describe("trackingIdFromMessageKey", () => {
  it("reads the last segment of a message key", () => {
    expect(trackingIdFromMessageKey("github:abc-123:C1:42")).toBe(42)
  })

  it("is null for a legacy key, a missing key, or a non-id", () => {
    expect(trackingIdFromMessageKey("d1-C1-7")).toBeNull()
    expect(trackingIdFromMessageKey(undefined)).toBeNull()
    expect(trackingIdFromMessageKey("github:d1:C1:0")).toBeNull()
  })
})

const mockBotPause = { findUnique: jest.fn(), upsert: jest.fn(), deleteMany: jest.fn() }
jest.mock("@/database/prisma", () => ({ prismaClient: { botPause: mockBotPause } }))
jest.mock("@/utils/logger", () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }))

import { PauseService } from "@/services/pause"

const row = { pausedByEmail: "a@x.com", pausedBySlackUserId: "U1", createdAt: new Date(5000) }

// A fresh instance per test: the singleton's cache would otherwise carry over.
const fresh = () => {
  ;(PauseService as unknown as { instance?: PauseService }).instance = undefined
  return PauseService.getInstance()
}

beforeEach(() => {
  mockBotPause.findUnique.mockReset().mockResolvedValue(null)
  mockBotPause.upsert.mockReset().mockResolvedValue(row)
  mockBotPause.deleteMany.mockReset().mockResolvedValue({ count: 1 })
})

describe("PauseService", () => {
  it("reads the row as who paused and when", async () => {
    mockBotPause.findUnique.mockResolvedValue(row)
    expect(await fresh().state(0)).toEqual({ byEmail: "a@x.com", bySlackUserId: "U1", at: 5000 })
  })

  it("reuses a read for a few seconds, then reads again", async () => {
    const pause = fresh()
    await pause.state(0)
    await pause.state(4_000)
    expect(mockBotPause.findUnique).toHaveBeenCalledTimes(1)
    await pause.state(6_000)
    expect(mockBotPause.findUnique).toHaveBeenCalledTimes(2)
  })

  it("reads as running when the database cannot answer", async () => {
    mockBotPause.findUnique.mockRejectedValue(new Error("db down"))
    expect(await fresh().isPaused()).toBe(false)
  })

  it("keeps who paused first when paused again, and is paused at once on this process", async () => {
    const pause = fresh()
    await pause.state(0)
    await pause.pause({ email: "b@x.com", slackUserId: "U2" }, 1)
    expect(mockBotPause.upsert).toHaveBeenCalledWith(expect.objectContaining({ update: {} }))
    expect(await pause.state(2)).toEqual({ byEmail: "a@x.com", bySlackUserId: "U1", at: 5000 })
  })

  it("is running at once on this process after a resume", async () => {
    mockBotPause.findUnique.mockResolvedValue(row)
    const pause = fresh()
    expect(await pause.isPaused()).toBe(true)
    await pause.resume({ slackUserId: "U1" })
    expect(await pause.isPaused()).toBe(false)
  })

  it("lets a failed write throw, so the admin is not told it worked", async () => {
    mockBotPause.upsert.mockRejectedValue(new Error("db down"))
    await expect(fresh().pause({ email: "a@x.com", slackUserId: "U1" })).rejects.toThrow("db down")
  })
})

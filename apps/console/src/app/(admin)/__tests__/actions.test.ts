jest.mock("next/cache", () => ({ refresh: jest.fn() }))
const mockRequireAdminAction = jest.fn()
jest.mock("@/lib/auth/guards", () => ({ requireAdminAction: () => mockRequireAdminAction() }))
const mockBotAction = jest.fn()
jest.mock("@/lib/bot-api", () => ({ botAction: (...args: unknown[]) => mockBotAction(...args) }))

import { pauseBot, retryJob, stopTrackings, unlinkAccount } from "../actions"

const session = { email: "admin@example.com", slackUserId: "U1", iat: 0 }

beforeEach(() => {
  jest.clearAllMocks()
  mockRequireAdminAction.mockResolvedValue({ ok: true, session })
  mockBotAction.mockResolvedValue({ ok: true, message: "done" })
})

describe("admin server actions", () => {
  it("refuses before calling the bot when the session is not an admin's", async () => {
    mockRequireAdminAction.mockResolvedValue({ ok: false, error: "Not an admin." })
    expect(await stopTrackings([1])).toEqual({ ok: false, message: "Not an admin." })
    expect(mockBotAction).not.toHaveBeenCalled()
  })

  it("hands a stop to the bot in the signed-in admin's name and returns its answer", async () => {
    expect(await stopTrackings([3, 4])).toEqual({ ok: true, message: "done" })
    expect(mockBotAction).toHaveBeenCalledWith(session, "/trackings/stop", { ids: [3, 4] })
  })

  it("rejects ids a browser could forge", async () => {
    for (const bad of [[], [0], [-1], [1.5], ["1"]] as unknown[][]) {
      expect((await stopTrackings(bad as number[])).ok).toBe(false)
    }
    expect((await unlinkAccount("1/../x" as unknown as number)).ok).toBe(false)
    expect(mockBotAction).not.toHaveBeenCalled()
  })

  it("never builds a path from a queue or job name outside the shapes Bull uses", async () => {
    expect((await retryJob("../admin", "1")).ok).toBe(false)
    expect((await retryJob("reactions", "1/../../pause")).ok).toBe(false)
    expect(mockBotAction).not.toHaveBeenCalled()
  })

  it("pauses through the bot", async () => {
    await pauseBot()
    expect(mockBotAction).toHaveBeenCalledWith(session, "/pause")
  })
})

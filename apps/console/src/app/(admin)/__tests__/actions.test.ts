jest.mock("next/cache", () => ({ refresh: jest.fn() }))
const mockRequireAdminAction = jest.fn()
jest.mock("@/lib/auth/guards", () => ({ requireAdminAction: () => mockRequireAdminAction() }))
const mockBotAction = jest.fn()
jest.mock("@/lib/bot-api", () => ({ botAction: (...args: unknown[]) => mockBotAction(...args) }))

import { pauseBot, retryJob, saveSettings, setChannel, setUserTracking, stopTrackings, unlinkAccount } from "../actions"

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

describe("access server actions", () => {
  const values = {
    newChannelsOn: true,
    sharedChannelsOn: false,
    membersMayTrack: true,
    guestsMayTrack: false,
    externalMayTrack: false,
    dmAdminsOnApproval: true,
  }

  it("saves every setting with the version the page loaded", async () => {
    await saveSettings(values, 4)
    expect(mockBotAction).toHaveBeenCalledWith(session, "/settings", { values, version: 4 })
  })

  it("rejects settings a browser could forge", async () => {
    expect((await saveSettings({ ...values, guestsMayTrack: "1" } as never, 4)).ok).toBe(false)
    expect((await saveSettings({ ...values, extra: true } as never, 4)).ok).toBe(false)
    expect((await saveSettings(values, -1)).ok).toBe(false)
    expect(mockBotAction).not.toHaveBeenCalled()
  })

  it("never builds a path from a channel or user id outside Slack's shapes", async () => {
    expect((await setChannel("../pause", false)).ok).toBe(false)
    expect((await setUserTracking("U1/../../pause", true)).ok).toBe(false)
    expect((await setUserTracking("U1", "on" as never)).ok).toBe(false)
    expect(mockBotAction).not.toHaveBeenCalled()
  })

  it("puts a person back on the default with null", async () => {
    await setUserTracking("U123", null)
    expect(mockBotAction).toHaveBeenCalledWith(session, "/users/U123/tracking", { mayTrack: null })
  })
})

const mockPrisma = {
  slackUser: { findUnique: jest.fn() },
}
jest.mock("@/database/prisma", () => ({ prismaClient: mockPrisma }))
const mockSnapshot = jest.fn()
const mockSave = jest.fn()
jest.mock("@/services/access-settings", () => ({
  accessSettings: { snapshot: () => mockSnapshot(), save: (...a: unknown[]) => mockSave(...a), get: jest.fn() },
}))
const mockRecordAudit = jest.fn()
jest.mock("@/services/admin/audit", () => ({ recordAudit: (...a: unknown[]) => mockRecordAudit(...a) }))
const mockSetPersonMayTrack = jest.fn()
jest.mock("@/services/access", () => ({
  ...jest.requireActual("@/services/access"),
  setPersonMayTrack: (...a: unknown[]) => mockSetPersonMayTrack(...a),
}))
const mockSetChannelOn = jest.fn()
jest.mock("@/services/channels", () => ({ setChannelOn: (...a: unknown[]) => mockSetChannelOn(...a) }))
jest.mock("@/utils/logger", () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }))

import { DEFAULT_ACCESS_SETTINGS } from "@mitten/wire"

import { parseSettingValues, saveSettings, setChannel, setUserTracking, trackingIs } from "@/services/admin/access"

const actor = { email: "a@x.com", slackUserId: "UA" }

beforeEach(() => {
  mockSnapshot.mockReset().mockResolvedValue({ values: DEFAULT_ACCESS_SETTINGS, version: 3 })
  mockSave.mockReset()
  mockRecordAudit.mockReset()
  mockSetPersonMayTrack.mockReset()
  mockSetChannelOn.mockReset()
  mockPrisma.slackUser.findUnique.mockReset().mockResolvedValue({ name: "Ana" })
})

describe("parseSettingValues", () => {
  it("takes every setting as a boolean, and nothing else", () => {
    expect(parseSettingValues({ ...DEFAULT_ACCESS_SETTINGS })).toEqual(DEFAULT_ACCESS_SETTINGS)
    expect(parseSettingValues({ ...DEFAULT_ACCESS_SETTINGS, guestsMayTrack: 1 })).toBeNull()
    expect(parseSettingValues({ ...DEFAULT_ACCESS_SETTINGS, isAdmin: true })).toBeNull()
    const { guestsMayTrack: _g, ...missing } = DEFAULT_ACCESS_SETTINGS
    expect(parseSettingValues(missing)).toBeNull()
    expect(parseSettingValues([])).toBeNull()
  })
})

describe("trackingIs", () => {
  it("finds people on by their switch, or with no switch by their kind's default", () => {
    expect(trackingIs(true, DEFAULT_ACCESS_SETTINGS)).toEqual({
      OR: [{ mayTrack: true }, { mayTrack: null, kind: { in: ["MEMBER"] } }],
    })
    expect(trackingIs(false, DEFAULT_ACCESS_SETTINGS)).toEqual({
      OR: [{ mayTrack: false }, { mayTrack: null, kind: { in: ["GUEST", "EXTERNAL"] } }],
    })
  })
})

describe("saveSettings", () => {
  it("writes one audit entry per setting that changed", async () => {
    mockSave.mockResolvedValue({ ok: true, changed: ["guestsMayTrack", "newChannelsOn"] })
    const next = { ...DEFAULT_ACCESS_SETTINGS, guestsMayTrack: true, newChannelsOn: false }
    expect(await saveSettings(next, 3, actor)).toEqual({ ok: true, message: "Saved 2 changes." })
    expect(mockRecordAudit).toHaveBeenCalledTimes(2)
    expect(mockRecordAudit).toHaveBeenCalledWith(
      actor,
      expect.objectContaining({ action: "save_settings", target: "Guests can track PRs", message: "off → on" })
    )
  })

  it("tells the admin to reload when another admin saved first, and audits nothing", async () => {
    mockSave.mockResolvedValue({ ok: false, conflict: true })
    expect(await saveSettings(DEFAULT_ACCESS_SETTINGS, 2, actor)).toEqual({
      ok: false,
      message: "Another admin changed these settings. Reload to see their values.",
    })
    expect(mockRecordAudit).not.toHaveBeenCalled()
  })
})

describe("setChannel", () => {
  it("answers null for a channel mitten has never been in, and audits nothing", async () => {
    mockSetChannelOn.mockResolvedValue(null)
    expect(await setChannel("C9", true, actor)).toBeNull()
    expect(mockRecordAudit).not.toHaveBeenCalled()
  })

  it("says turning a channel off stops its posts, and audits it", async () => {
    mockSetChannelOn.mockResolvedValue({ name: "design" })
    expect((await setChannel("C1", false, actor))?.message).toBe(
      "mitten is off in #design. Nothing posts there until you turn it back on."
    )
    expect(mockRecordAudit).toHaveBeenCalledWith(
      actor,
      expect.objectContaining({ action: "set_channel", target: "#design" })
    )
  })
})

describe("setUserTracking", () => {
  it("says the person gets a DM when a refused person is turned on", async () => {
    mockSetPersonMayTrack.mockResolvedValue({ before: false, after: true, wasRefused: true })
    expect((await setUserTracking("U1", true, actor))?.message).toBe("Ana can track PRs. They get a DM saying so.")
  })

  it("names the default when reset", async () => {
    mockSetPersonMayTrack.mockResolvedValue({ before: true, after: false, wasRefused: false })
    expect((await setUserTracking("U1", null, actor))?.message).toBe("Back to the default: Ana cannot track PRs.")
    expect(mockRecordAudit).toHaveBeenCalledWith(
      actor,
      expect.objectContaining({ action: "set_user_tracking", message: "reset to default (off)" })
    )
  })

  it("answers null for someone who never used mitten", async () => {
    mockSetPersonMayTrack.mockResolvedValue(null)
    expect(await setUserTracking("U9", true, actor)).toBeNull()
  })
})

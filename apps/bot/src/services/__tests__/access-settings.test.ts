const mockAccessSettings = { findUnique: jest.fn(), create: jest.fn(), updateMany: jest.fn() }
jest.mock("@/database/prisma", () => ({ prismaClient: { accessSettings: mockAccessSettings } }))
jest.mock("@/utils/logger", () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }))

import { DEFAULT_ACCESS_SETTINGS } from "@mitten/wire"

import { AccessSettingsService } from "@/services/access-settings"

const fresh = () => {
  ;(AccessSettingsService as unknown as { instance?: AccessSettingsService }).instance = undefined
  return AccessSettingsService.getInstance()
}

const saved = { ...DEFAULT_ACCESS_SETTINGS, guestsMayTrack: true, version: 3, id: 1 }
const admin = { email: "a@x.com" }

beforeEach(() => {
  mockAccessSettings.findUnique.mockReset().mockResolvedValue(null)
  mockAccessSettings.create.mockReset().mockResolvedValue({})
  mockAccessSettings.updateMany.mockReset().mockResolvedValue({ count: 1 })
})

describe("AccessSettingsService", () => {
  it("answers the defaults at version 0 before anything is saved", async () => {
    expect(await fresh().snapshot()).toEqual({ values: DEFAULT_ACCESS_SETTINGS, version: 0 })
  })

  it("falls back to the defaults, never to open access, when the row cannot be read", async () => {
    mockAccessSettings.findUnique.mockRejectedValue(new Error("db down"))
    const values = await fresh().get()
    expect(values.guestsMayTrack).toBe(false)
    expect(values.externalMayTrack).toBe(false)
    expect(values.sharedChannelsOn).toBe(false)
  })

  it("reads the saved row without its bookkeeping columns", async () => {
    mockAccessSettings.findUnique.mockResolvedValue(saved)
    expect(await fresh().snapshot()).toEqual({
      values: { ...DEFAULT_ACCESS_SETTINGS, guestsMayTrack: true },
      version: 3,
    })
  })

  it("reuses a read for a few seconds", async () => {
    const settings = fresh()
    await settings.snapshot(0)
    await settings.snapshot(4_000)
    expect(mockAccessSettings.findUnique).toHaveBeenCalledTimes(1)
    await settings.snapshot(6_000)
    expect(mockAccessSettings.findUnique).toHaveBeenCalledTimes(2)
  })

  it("saves against the loaded version and names what changed", async () => {
    mockAccessSettings.findUnique.mockResolvedValue(saved)
    const next = { ...DEFAULT_ACCESS_SETTINGS, guestsMayTrack: true, newChannelsOn: false }
    const result = await fresh().save(next, 3, admin)
    expect(mockAccessSettings.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 1, version: 3 }, data: expect.objectContaining({ version: 4 }) })
    )
    expect(result).toEqual({ ok: true, snapshot: { values: next, version: 4 }, changed: ["newChannelsOn"] })
  })

  it("refuses a save against a version another admin has moved past", async () => {
    mockAccessSettings.findUnique.mockResolvedValue(saved)
    mockAccessSettings.updateMany.mockResolvedValue({ count: 0 })
    expect(await fresh().save(DEFAULT_ACCESS_SETTINGS, 2, admin)).toEqual({ ok: false, conflict: true })
  })

  it("refuses a first save when another first save created the row", async () => {
    mockAccessSettings.create.mockRejectedValue(Object.assign(new Error("unique"), { code: "P2002" }))
    expect(await fresh().save(DEFAULT_ACCESS_SETTINGS, 0, admin)).toEqual({ ok: false, conflict: true })
  })

  it("refuses a first save when a row already exists", async () => {
    mockAccessSettings.findUnique.mockResolvedValue(saved)
    expect(await fresh().save(DEFAULT_ACCESS_SETTINGS, 0, admin)).toEqual({ ok: false, conflict: true })
    expect(mockAccessSettings.create).not.toHaveBeenCalled()
  })

  it("serves the saved values at once on this process", async () => {
    const settings = fresh()
    await settings.snapshot(0)
    const next = { ...DEFAULT_ACCESS_SETTINGS, membersMayTrack: false }
    await settings.save(next, 0, admin, 1)
    expect(await settings.snapshot(2)).toEqual({ values: next, version: 1 })
  })

  it("lets a failed write throw, so the admin is not told it saved", async () => {
    mockAccessSettings.create.mockRejectedValue(new Error("db down"))
    await expect(fresh().save(DEFAULT_ACCESS_SETTINGS, 0, admin)).rejects.toThrow("db down")
  })
})

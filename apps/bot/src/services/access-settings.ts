import { type AccessSettingValues, DEFAULT_ACCESS_SETTINGS } from "@mitten/wire"

import { prismaClient } from "@/database/prisma"
import { logger } from "@/utils/logger"

/** The single `access_settings` row's id. */
const SETTINGS_ROW = 1

/** How long a read is reused, as for the pause switch: a save reaches every replica within this long. */
const CACHE_MS = 5_000

const FIELDS = Object.keys(DEFAULT_ACCESS_SETTINGS) as (keyof AccessSettingValues)[]

export interface AccessSettingsSnapshot {
  values: AccessSettingValues
  /** Goes up by one on each save; 0 while nothing has been saved. */
  version: number
}

export type SaveSettingsResult =
  | { ok: true; snapshot: AccessSettingsSnapshot; changed: (keyof AccessSettingValues)[] }
  | { ok: false; conflict: true }

/**
 * The console's Settings page: one Postgres row, absent until the first save.
 *
 * Saving is versioned. The console sends the version it loaded, and a save against an older
 * version is refused, so an admin never overwrites a change they have not seen.
 */
export class AccessSettingsService {
  private static instance: AccessSettingsService
  private cached: { snapshot: AccessSettingsSnapshot; at: number } | null = null

  private constructor() {}

  public static getInstance(): AccessSettingsService {
    AccessSettingsService.instance ??= new AccessSettingsService()
    return AccessSettingsService.instance
  }

  /** The current values and version. Fails to the defaults: an unreadable row never opens access up. */
  async snapshot(now = Date.now()): Promise<AccessSettingsSnapshot> {
    if (this.cached && now - this.cached.at < CACHE_MS) return this.cached.snapshot
    let snapshot: AccessSettingsSnapshot = { values: { ...DEFAULT_ACCESS_SETTINGS }, version: 0 }
    try {
      const row = await prismaClient.accessSettings.findUnique({ where: { id: SETTINGS_ROW } })
      if (row) snapshot = { values: pick(row), version: row.version }
    } catch (error) {
      logger.warn("Could not read the access settings; using the defaults", { error })
    }
    this.cached = { snapshot, at: now }
    return snapshot
  }

  async get(): Promise<AccessSettingValues> {
    return (await this.snapshot()).values
  }

  /**
   * Saves `values` if the stored version is still `expectedVersion`. Throws when the write fails;
   * answers `conflict` when another save got there first.
   */
  async save(
    values: AccessSettingValues,
    expectedVersion: number,
    by: { email: string },
    now = Date.now()
  ): Promise<SaveSettingsResult> {
    const data = { ...pick(values), version: expectedVersion + 1, updatedByEmail: by.email }
    const before = await prismaClient.accessSettings.findUnique({ where: { id: SETTINGS_ROW } })
    const previous = before ? pick(before) : DEFAULT_ACCESS_SETTINGS

    if (expectedVersion === 0) {
      if (before) return { ok: false, conflict: true }
      try {
        await prismaClient.accessSettings.create({ data: { id: SETTINGS_ROW, ...data } })
      } catch (error) {
        // Another admin's first save won the race for the row.
        if ((error as { code?: string }).code === "P2002") return { ok: false, conflict: true }
        throw error
      }
    } else {
      const { count } = await prismaClient.accessSettings.updateMany({
        where: { id: SETTINGS_ROW, version: expectedVersion },
        data,
      })
      if (count === 0) return { ok: false, conflict: true }
    }

    const snapshot = { values: pick(values), version: expectedVersion + 1 }
    this.cached = { snapshot, at: now }
    const changed = FIELDS.filter((field) => previous[field] !== snapshot.values[field])
    logger.info("Access settings saved", { changedSettings: changed, settingsVersion: snapshot.version })
    return { ok: true, snapshot, changed }
  }
}

function pick(source: AccessSettingValues): AccessSettingValues {
  return Object.fromEntries(FIELDS.map((field) => [field, source[field]])) as unknown as AccessSettingValues
}

export const accessSettings = AccessSettingsService.getInstance()

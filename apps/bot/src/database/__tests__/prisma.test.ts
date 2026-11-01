import type { Prisma } from "@mitten/db"

import { buildPrismaLogConfig, formatPrismaQueryLog } from "@/database/prisma"

// The module builds its client on import; a stub with a no-op `$on` keeps that offline.
jest.mock("@mitten/db", () => ({ PrismaClient: jest.fn(() => ({ $on: jest.fn() })) }))

const sortedLevels = (logLevel: string) =>
  buildPrismaLogConfig(logLevel)
    .map(({ level }) => level)
    .sort()

describe("buildPrismaLogConfig", () => {
  const anyLevel = ["", "info", "warn", "error", "debug", "verbose", "silly", "trace", "not-a-level"]

  // A string-form definition is the regression: Prisma would print to stdout and bypass winston.
  it.each(anyLevel)("uses event emission only, for LOG_LEVEL %p", (logLevel) => {
    const emitModes = new Set(buildPrismaLogConfig(logLevel).map(({ emit }) => emit))
    expect([...emitModes]).toEqual(["event"])
  })

  it.each(anyLevel)("keeps error and warn on, for LOG_LEVEL %p", (logLevel) => {
    expect(sortedLevels(logLevel)).toEqual(expect.arrayContaining(["error", "warn"]))
  })

  it.each(["", "info", "warn", "error", "verbose", "silly", "trace", "not-a-level"])(
    "leaves SQL logging off for LOG_LEVEL %p",
    (logLevel) => {
      expect(sortedLevels(logLevel)).toEqual(["error", "warn"])
    }
  )

  it.each(["debug", "DEBUG", "Debug", " debug ", "\tdebug\n"])("turns SQL logging on for LOG_LEVEL %p", (logLevel) => {
    expect(sortedLevels(logLevel)).toEqual(["error", "query", "warn"])
  })

  describe("against NODE_ENV", () => {
    const savedNodeEnv = process.env.NODE_ENV
    afterEach(() => {
      process.env.NODE_ENV = savedNodeEnv
    })

    // The deployment controls NODE_ENV; reading it is how SQL would leak into production logs.
    it.each(["development", "production", "test"])("is unaffected by NODE_ENV=%s", (nodeEnv) => {
      process.env.NODE_ENV = nodeEnv
      expect(sortedLevels("info")).toEqual(["error", "warn"])
    })
  })
})

describe("formatPrismaQueryLog", () => {
  const event: Prisma.QueryEvent = {
    timestamp: new Date("2026-08-08T00:00:00Z"),
    query: 'SELECT "id" FROM "public"."account_links" WHERE "username" = $1',
    params: '["alice@example.com"]',
    duration: 12,
    target: "quaint::connector::metrics",
  }

  it("keeps the SQL, the target and the duration in milliseconds", () => {
    expect(formatPrismaQueryLog(event)).toEqual({ query: event.query, target: event.target, durationMs: 12 })
  })

  it("never carries the bound values into the log", () => {
    const fields = formatPrismaQueryLog(event)
    expect(Object.keys(fields)).not.toContain("params")
    expect(JSON.stringify(fields)).not.toMatch(/alice@example\.com/)
  })
})

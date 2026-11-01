import { bucketKey, fill, lastDays, lastWeeks, localDateKey } from "../usage"

// 2026-11-01 01:00 in Vietnam is 2026-10-31 18:00 UTC: the local day has turned, the UTC one has not.
const NOW = Date.UTC(2026, 9, 31, 18, 0)

describe("usage buckets", () => {
  it("dates an instant by its Vietnam-local day", () => {
    expect(localDateKey(NOW)).toBe("2026-11-01")
  })

  it("lists the last days oldest first, ending on today's local date", () => {
    expect(lastDays(3, NOW)).toEqual(["2026-10-30", "2026-10-31", "2026-11-01"])
  })

  it("starts each week on its Monday, as date_trunc('week') does", () => {
    // 2026-11-01 is a Sunday, so its week began Monday 26 October.
    expect(lastWeeks(2, NOW)).toEqual(["2026-10-19", "2026-10-26"])
  })

  it("keys a Postgres bucket by its digits, which are already local", () => {
    expect(bucketKey(new Date("2026-10-26T00:00:00Z"))).toBe("2026-10-26")
  })

  it("gives an empty bucket a zero rather than dropping it", () => {
    expect(fill(["a", "b"], new Map([["b", 4]]))).toEqual([
      { key: "a", value: 0 },
      { key: "b", value: 4 },
    ])
  })
})

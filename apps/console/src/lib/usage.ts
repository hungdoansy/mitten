import { VN_TIME_ZONE } from "@/lib/format"

/**
 * Date bucketing for the usage charts. Postgres groups by Vietnam-local day or week
 * (`date_trunc(…, created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')`), which comes back as a timestamp
 * whose UTC digits are the local date; these helpers produce the same keys for every bucket in
 * the window, so a day with nothing in it still gets a zero bar.
 */

const DAY_MS = 24 * 60 * 60 * 1000

/** `2026-11-01`: the Vietnam-local calendar date of an instant. */
export function localDateKey(at: Date | number): string {
  return new Date(at).toLocaleDateString("en-CA", { timeZone: VN_TIME_ZONE })
}

/** The key of a row Postgres bucketed: its UTC digits are already the local date. */
export function bucketKey(bucket: Date): string {
  return bucket.toISOString().slice(0, 10)
}

/** The last `count` local days, oldest first, ending today. */
export function lastDays(count: number, now = Date.now()): string[] {
  return Array.from({ length: count }, (_, i) => localDateKey(now - (count - 1 - i) * DAY_MS))
}

/** The Monday starting each of the last `count` local weeks, oldest first — `date_trunc('week')`'s keys. */
export function lastWeeks(count: number, now = Date.now()): string[] {
  const today = new Date(`${localDateKey(now)}T00:00:00Z`)
  const sinceMonday = (today.getUTCDay() + 6) % 7
  const monday = today.getTime() - sinceMonday * DAY_MS
  return Array.from({ length: count }, (_, i) => bucketKey(new Date(monday - (count - 1 - i) * 7 * DAY_MS)))
}

/** `{ "2026-11-01": 3 }` → one number per key, zero where absent. */
export function fill(keys: string[], counts: Map<string, number>): { key: string; value: number }[] {
  return keys.map((key) => ({ key, value: counts.get(key) ?? 0 }))
}

/** `1 Nov`, for an axis label. */
export function shortDate(key: string): string {
  return new Date(`${key}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })
}

/**
 * Narrowing for the list filters the console sends as query parameters. The bot validates with
 * these before a value reaches Prisma; the console uses the same ones to fill its filter forms.
 */

import { PROVIDER_COLUMNS, type Provider } from "./providers"

/** `PRTrackingStatus` in `packages/db/prisma/schema.prisma`, restated so this package needs no Prisma. */
export const TRACKING_STATUSES = ["TRACKING", "PAUSED", "STOPPED"] as const
export type TrackingStatus = (typeof TRACKING_STATUSES)[number]

/** `MessageDeliveryStatus` in the schema. */
export type DeliveryStatus = "PENDING" | "DELIVERED" | "FAILED" | "RETRYING"

/** A query parameter as both Next's `searchParams` and the bot's parsed query hand it over. */
export type QueryValue = string | string[] | undefined

/**
 * Return a stored URL only if it is http(s), else null.
 *
 * `pr_trackings.url` ends up in an `href`, and React does not sanitize `href` — a stored
 * `javascript:…` would render as a working link. Today it cannot: the bot stores only what a
 * provider's `matchPrUrls` accepted, and both matchers are anchored to `https?://`. A backfill
 * script, an import, or a second write path would break that silently; the check is one comparison.
 */
export function safeExternalUrl(raw: string | null | undefined): string | null {
  if (!raw) return null
  try {
    const { protocol } = new URL(raw)
    return protocol === "https:" || protocol === "http:" ? raw : null
  } catch {
    // Not a URL at all — a relative path or garbage. Never becomes an href.
    return null
  }
}

/** Narrow a `?status=` value to a tracking status, in any case. */
export function parseStatusFilter(raw: QueryValue): TrackingStatus | null {
  if (typeof raw !== "string") return null
  const upper = raw.trim().toUpperCase()
  return TRACKING_STATUSES.find((s) => s === upper) ?? null
}

/** Narrow a `?provider=` value to a provider. */
export function parseProviderFilter(raw: QueryValue): Provider | null {
  return PROVIDER_COLUMNS.find((column) => column === raw) ?? null
}

/** A Slack channel id (`C…`, `G…`), or null. */
export function parseChannelFilter(raw: QueryValue): string | null {
  return typeof raw === "string" && /^[A-Z0-9]+$/.test(raw) ? raw : null
}

/** A `?quiet=1` style switch: on for `1` or `true`, off for anything else. */
export function parseFlag(raw: QueryValue): boolean {
  return raw === "1" || raw === "true"
}

/** `?status=` on the Channels page. */
export type ChannelStatusFilter = "on" | "off" | "waiting"
export function parseChannelStatusFilter(raw: QueryValue): ChannelStatusFilter | null {
  return raw === "on" || raw === "off" || raw === "waiting" ? raw : null
}

/** `?kind=` on the Users page. */
export function parseUserKindFilter(raw: QueryValue): "MEMBER" | "GUEST" | "EXTERNAL" | null {
  return raw === "MEMBER" || raw === "GUEST" || raw === "EXTERNAL" ? raw : null
}

/** `?tracking=on|off` on the Users page. */
export function parseOnOffFilter(raw: QueryValue): boolean | null {
  if (raw === "on") return true
  if (raw === "off") return false
  return null
}

/** A Slack user id (`U…`, `W…`), or null. */
export function parseSlackUserId(raw: QueryValue): string | null {
  return typeof raw === "string" && /^[UW][A-Z0-9]+$/.test(raw) ? raw : null
}

import crypto from "node:crypto"

import { config } from "@/lib/config"

/**
 * The OAuth `state` that ties a Slack callback to the browser that started sign-in.
 *
 * A random nonce goes to Slack in the authorize URL and into an httpOnly cookie scoped to the
 * callback; the callback accepts only a `state` equal to that cookie, then clears it. That stops
 * login CSRF (an attacker cannot make your browser finish a sign-in they started) without the
 * console holding any store of its own.
 *
 * A replayed callback URL is refused twice over: in another browser it has no matching cookie,
 * and in the same one Slack's authorization code is single-use, so the exchange fails.
 */

export const STATE_COOKIE = "mitten_console_oauth_state"

/** 10 minutes, the same window the bot gives an account-link flow. */
const STATE_TTL_SECONDS = 600

export const STATE_COOKIE_PATH = "/api/auth/slack/callback"

export function issueState(): string {
  return crypto.randomBytes(32).toString("hex")
}

/** Lax so the top-level redirect back from slack.com carries it; scoped to the one route that reads it. */
export function stateCookieOptions(maxAge = STATE_TTL_SECONDS) {
  return { httpOnly: true, sameSite: "lax" as const, secure: config.secureCookies, path: STATE_COOKIE_PATH, maxAge }
}

/** Whether the callback's `state` is the one this browser was given. Constant-time, and never true for an empty value. */
export function stateMatches(fromQuery: string | null | undefined, fromCookie: string | null | undefined): boolean {
  if (!fromQuery || !fromCookie) return false
  const a = Buffer.from(fromQuery)
  const b = Buffer.from(fromCookie)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

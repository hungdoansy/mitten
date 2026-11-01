import crypto from "node:crypto"

import { config } from "@/lib/config"

/**
 * The signed session cookie: `base64url(payload).base64url(hmac)`.
 *
 * Signed, not encrypted — nothing in the payload is secret. What matters is that a
 * client cannot forge or edit one, and that its lifetime is bounded by a value the
 * client does not control.
 */

export const SESSION_COOKIE = "mitten_console_session"

export interface SessionPayload {
  /** Slack profile email, compared against the admin allowlist on every request. */
  email: string
  /** Slack user id of the signed-in admin. */
  slackUserId: string
  /** Issued-at, seconds since epoch. */
  iat: number
}

const b64u = (buf: Buffer) => buf.toString("base64url")

function sign(body: string): string {
  return b64u(crypto.createHmac("sha256", config.session.secret).update(body).digest())
}

export function createSession(payload: Omit<SessionPayload, "iat">, now = Date.now()): string {
  const full: SessionPayload = { ...payload, iat: Math.floor(now / 1000) }
  const body = b64u(Buffer.from(JSON.stringify(full)))
  return `${body}.${sign(body)}`
}

/**
 * Returns the payload only for a cookie this server signed and that has not aged out.
 *
 * The expiry lives in the signed payload rather than resting on the cookie's own
 * `Max-Age`: cookie attributes are client-side state, so a client that keeps sending
 * an expired cookie would otherwise be honored indefinitely.
 *
 * Never throws — a malformed, forged or stale cookie is indistinguishable from no
 * cookie to every caller, so there is no shape of bad input that yields a session.
 */
export function readSession(raw: string | undefined, now = Date.now()): SessionPayload | null {
  if (!raw) return null

  const dot = raw.indexOf(".")
  if (dot <= 0 || dot === raw.length - 1) return null

  const body = raw.slice(0, dot)
  const provided = Buffer.from(raw.slice(dot + 1))
  const expected = Buffer.from(sign(body))

  // Length check first: timingSafeEqual throws on a length mismatch, and an
  // attacker controls the length.
  if (provided.length !== expected.length) return null
  if (!crypto.timingSafeEqual(provided, expected)) return null

  let payload: SessionPayload
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SessionPayload
  } catch {
    return null
  }

  if (typeof payload?.email !== "string" || typeof payload?.slackUserId !== "string") return null
  if (typeof payload?.iat !== "number" || !Number.isFinite(payload.iat)) return null

  const ageSeconds = Math.floor(now / 1000) - payload.iat
  // A negative age means a clock skew or a forged-but-correctly-signed future
  // timestamp; treat anything outside the window as expired.
  if (ageSeconds < 0 || ageSeconds > config.session.maxAgeSeconds) return null

  return payload
}

/** Cookie attributes. `Secure` is dropped only under `next dev`, the local http origin where it would prevent the cookie being set at all. */
export function sessionCookieOptions(now = Date.now()) {
  void now
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: config.secureCookies,
    path: "/",
    maxAge: config.session.maxAgeSeconds,
  }
}

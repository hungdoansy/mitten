import { createSession, readSession, sessionCookieOptions } from "../session"

const SECRET = "console-session-secret-for-tests"
const MAX_AGE = 12 * 60 * 60

jest.mock("@/lib/config", () => ({
  config: {
    secureCookies: true,
    session: { secret: "console-session-secret-for-tests", maxAgeSeconds: 12 * 60 * 60 },
  },
}))

const NOW = 1_760_000_000_000
const SUBJECT = { email: "admin@example.com", slackUserId: "U123" }

describe("session cookie", () => {
  it("round-trips a session it signed", () => {
    const session = readSession(createSession(SUBJECT, NOW), NOW)
    expect(session).toMatchObject(SUBJECT)
  })

  it("carries the Slack user id, which console writes are attributed to", () => {
    expect(readSession(createSession(SUBJECT, NOW), NOW)?.slackUserId).toBe("U123")
  })

  it("rejects a tampered payload, so the email cannot be swapped for an admin's", () => {
    const cookie = createSession({ email: "outsider@example.com", slackUserId: "U9" }, NOW)
    const [, sig] = cookie.split(".")
    const forged = `${Buffer.from(JSON.stringify({ ...SUBJECT, iat: Math.floor(NOW / 1000) })).toString("base64url")}.${sig}`
    expect(readSession(forged, NOW)).toBeNull()
  })

  it("rejects a cookie signed with a different secret", () => {
    // Same shape, wrong key: what an attacker who knows the format but not the secret produces.
    const body = Buffer.from(JSON.stringify({ ...SUBJECT, iat: Math.floor(NOW / 1000) })).toString("base64url")
    const wrong = require("node:crypto").createHmac("sha256", "not-the-secret").update(body).digest("base64url")
    expect(readSession(`${body}.${wrong}`, NOW)).toBeNull()
  })

  it("expires once the signed age exceeds the window", () => {
    const cookie = createSession(SUBJECT, NOW)
    expect(readSession(cookie, NOW + (MAX_AGE + 1) * 1000)).toBeNull()
  })

  it("still accepts a session one second inside the window", () => {
    const cookie = createSession(SUBJECT, NOW)
    expect(readSession(cookie, NOW + (MAX_AGE - 1) * 1000)).not.toBeNull()
  })

  it("rejects a future-dated cookie rather than trusting a negative age", () => {
    const cookie = createSession(SUBJECT, NOW + 60_000)
    expect(readSession(cookie, NOW)).toBeNull()
  })

  it("rejects malformed shapes instead of throwing", () => {
    for (const bad of [undefined, "", "no-dot", ".", "a.", ".b", "!!!.???"]) {
      expect(() => readSession(bad as string | undefined, NOW)).not.toThrow()
      expect(readSession(bad as string | undefined, NOW)).toBeNull()
    }
  })

  it("rejects a validly-signed payload missing required fields", () => {
    const body = Buffer.from(JSON.stringify({ email: "a@b.c" })).toString("base64url")
    const sig = require("node:crypto").createHmac("sha256", SECRET).update(body).digest("base64url")
    expect(readSession(`${body}.${sig}`, NOW)).toBeNull()
  })

  it("sets httpOnly, SameSite=Lax and Secure outside next dev", () => {
    const opts = sessionCookieOptions()
    expect(opts.httpOnly).toBe(true)
    expect(opts.sameSite).toBe("lax")
    expect(opts.secure).toBe(true)
    expect(opts.maxAge).toBe(MAX_AGE)
  })
})

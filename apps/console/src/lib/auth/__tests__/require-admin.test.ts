import { checkAdmin } from "../require-admin"
import { createSession } from "../session"

const mockConfig = {
  appEnv: "production",
  adminEmails: ["admin@example.com"],
  slack: { teamId: "" },
  session: { secret: "console-session-secret-for-tests", maxAgeSeconds: 12 * 60 * 60 },
}
// A getter, because jest.mock is hoisted above the const it reads.
jest.mock("@/lib/config", () => ({
  get config() {
    return mockConfig
  },
}))

const ADMIN = "admin@example.com"

const NOW = 1_760_000_000_000

beforeEach(() => {
  mockConfig.slack.teamId = "T0AAAAAAA"
  mockConfig.adminEmails = [ADMIN]
})

const cookieFor = (email: string, at = NOW) => createSession({ email, slackUserId: "U123" }, at)

describe("checkAdmin", () => {
  it("admits an allowlisted admin", () => {
    const check = checkAdmin(cookieFor(ADMIN), NOW)
    expect(check.ok).toBe(true)
  })

  it("reports no-session for an absent cookie", () => {
    expect(checkAdmin(undefined, NOW)).toEqual({ ok: false, reason: "no-session" })
  })

  it("reports no-session for a forged cookie, never leaking that it parsed", () => {
    expect(checkAdmin("garbage.signature", NOW)).toEqual({ ok: false, reason: "no-session" })
  })

  it("distinguishes not-admin from no-session — the difference that prevents a redirect loop", () => {
    // An authenticated non-admin redirected to sign-in re-authenticates successfully
    // and lands right back here. The reasons must stay distinguishable.
    const check = checkAdmin(cookieFor("stranger@example.com"), NOW)
    expect(check).toMatchObject({ ok: false, reason: "not-admin" })
  })

  it("re-reads the allowlist per call, so de-provisioning ends a live session", () => {
    const cookie = cookieFor(ADMIN)
    expect(checkAdmin(cookie, NOW).ok).toBe(true)

    mockConfig.adminEmails = ["someone-else@example.com"]
    // Same cookie, same signature, still in date — refused because the list moved.
    expect(checkAdmin(cookie, NOW)).toMatchObject({ reason: "not-admin" })
  })

  it("refuses an expired session even for an admin", () => {
    const cookie = cookieFor(ADMIN, NOW)
    expect(checkAdmin(cookie, NOW + 13 * 60 * 60 * 1000)).toMatchObject({ reason: "no-session" })
  })

  it("refuses everyone while the allowlist is empty", () => {
    mockConfig.adminEmails = []
    expect(checkAdmin(cookieFor(ADMIN), NOW)).toMatchObject({ reason: "not-admin" })
  })

  it("matches the allowlist case-insensitively", () => {
    expect(checkAdmin(cookieFor(ADMIN.toUpperCase()), NOW).ok).toBe(true)
  })

  it("refuses everyone while no workspace is configured, admin or not", () => {
    mockConfig.slack.teamId = ""
    expect(checkAdmin(cookieFor(ADMIN), NOW)).toEqual({
      ok: false,
      reason: "workspace-unconfigured",
    })
  })
})

import { claimsFromIdToken, decideFromClaims } from "../slack-oauth"

const mockConfig = {
  adminEmails: ["admin@example.com"],
  slack: { clientId: "cid", clientSecret: "csecret", botToken: "xoxb", teamId: "" },
}
// A getter, because jest.mock is hoisted above the const it reads.
jest.mock("@/lib/config", () => ({
  get config() {
    return mockConfig
  },
}))

const ADMIN = "admin@example.com"

const WORKSPACE = "T0AAAAAAA"
const TEAM_CLAIM = "https://slack.com/team_id"

// An unset SLACK_TEAM_ID authenticates nobody; these tests set it to exercise the
// configured path.
beforeEach(() => {
  mockConfig.slack.teamId = WORKSPACE
})

const claims = (over: Record<string, unknown> = {}) => ({
  [TEAM_CLAIM]: WORKSPACE,
  email: ADMIN,
  email_verified: true,
  sub: "U123",
  ...over,
})

describe("decideFromClaims", () => {
  it("accepts an admin from the configured workspace", () => {
    expect(decideFromClaims(claims())).toEqual({
      ok: true,
      email: ADMIN,
      slackUserId: "U123",
    })
  })

  it("refuses a valid token from a different workspace", () => {
    // The allowlist alone is not a workspace check: any workspace can hold an
    // account with any address.
    expect(decideFromClaims(claims({ [TEAM_CLAIM]: "T9ZZZZZZZ" }))).toMatchObject({
      ok: false,
      reason: "wrong-workspace",
    })
  })

  it("refuses when the token carries no team at all", () => {
    expect(decideFromClaims(claims({ [TEAM_CLAIM]: undefined }))).toMatchObject({ reason: "wrong-workspace" })
  })

  it("refuses everyone while the workspace is unconfigured", () => {
    mockConfig.slack.teamId = ""
    expect(decideFromClaims(claims())).toEqual({ ok: false, reason: "workspace-unconfigured" })
  })

  it("refuses an email Slack has not verified", () => {
    expect(decideFromClaims(claims({ email_verified: false }))).toMatchObject({ reason: "no-email" })
  })

  it("refuses a workspace member who is not on the admin list", () => {
    expect(decideFromClaims(claims({ email: "someone-else@example.com" }))).toMatchObject({ reason: "not-admin" })
  })

  it("accepts an allowlisted address in different casing", () => {
    const shouted = ADMIN.toUpperCase()
    expect(decideFromClaims(claims({ email: shouted })).ok).toBe(true)
  })

  it("refuses when the token carries no subject to attribute writes to", () => {
    expect(decideFromClaims(claims({ sub: undefined })).ok).toBe(false)
  })
})

describe("claimsFromIdToken", () => {
  it("reads the payload segment", () => {
    const payload = Buffer.from(JSON.stringify({ email: "a@b.c" })).toString("base64url")
    expect(claimsFromIdToken(`header.${payload}.sig`)).toEqual({ email: "a@b.c" })
  })

  it("returns null for a token that is not three segments", () => {
    expect(claimsFromIdToken("only.two")).toBeNull()
  })

  it("returns null rather than throwing on an undecodable payload", () => {
    expect(claimsFromIdToken("h.!!!not-base64!!!.s")).toBeNull()
  })
})

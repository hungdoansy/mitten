jest.mock("@/lib/config", () => ({ config: { secureCookies: true } }))

import { issueState, stateCookieOptions, stateMatches } from "@/lib/auth/state"

describe("OAuth state", () => {
  it("issues a fresh, unguessable nonce each time", () => {
    const a = issueState()
    expect(a).toMatch(/^[0-9a-f]{64}$/)
    expect(issueState()).not.toBe(a)
  })

  it("accepts only the state this browser's cookie holds", () => {
    const nonce = issueState()
    expect(stateMatches(nonce, nonce)).toBe(true)
    expect(stateMatches(nonce, issueState())).toBe(false)
    expect(stateMatches(nonce, nonce.slice(1))).toBe(false)
  })

  it("never matches when either side is missing", () => {
    expect(stateMatches("", "")).toBe(false)
    expect(stateMatches(null, "x")).toBe(false)
    expect(stateMatches("x", undefined)).toBe(false)
  })

  it("keeps the cookie to the callback route, out of reach of scripts", () => {
    expect(stateCookieOptions()).toEqual(
      expect.objectContaining({ httpOnly: true, sameSite: "lax", secure: true, path: "/api/auth/slack/callback" })
    )
  })
})

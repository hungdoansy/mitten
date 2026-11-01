import { signInNotice } from "../sign-in"

describe("signInNotice", () => {
  it("says nothing on a plain visit", () => {
    expect(signInNotice({})).toBeNull()
  })

  it("names each refusal the callback can send back", () => {
    expect(signInNotice({ error: "not-admin" })).toEqual({ tone: "bad", text: expect.stringMatching(/admin list/) })
    expect(signInNotice({ error: "invalid-state" })?.text).toMatch(/expired/)
  })

  it("falls back to a generic line for a reason it does not know, never echoing the query", () => {
    expect(signInNotice({ error: "<script>" })).toEqual({ tone: "bad", text: "Signing in did not work. Start again." })
  })

  it("confirms a sign-out and an ended session", () => {
    expect(signInNotice({ "signed-out": "1" })?.tone).toBe("info")
    expect(signInNotice({ expired: "1" })?.text).toMatch(/session ended/)
  })
})

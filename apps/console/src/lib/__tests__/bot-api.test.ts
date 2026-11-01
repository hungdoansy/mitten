jest.mock("@/lib/config", () => ({
  config: { bot: { url: "http://bot:7060", apiSecret: "s".repeat(32) } },
}))

import { ADMIN_JWT_AUDIENCE } from "@mitten/wire"
import { jwtVerify } from "jose"

import { botAction, botGet, mintToken, refusal } from "@/lib/bot-api"

const session = { email: "admin@example.com", slackUserId: "U1", iat: 0 }
const fetchMock = jest.fn()

beforeEach(() => {
  fetchMock.mockReset()
  global.fetch = fetchMock as unknown as typeof fetch
})

const reply = (status: number, body: unknown) =>
  ({ ok: status < 400, status, json: async () => body }) as unknown as Response

describe("mintToken", () => {
  it("names the admin, for the bot's audience, for one minute", async () => {
    const now = Date.now()
    const { payload } = await jwtVerify(await mintToken(session, now), new TextEncoder().encode("s".repeat(32)), {
      audience: ADMIN_JWT_AUDIENCE,
    })
    expect(payload.sub).toBe("U1")
    expect(payload.email).toBe("admin@example.com")
    expect(payload.exp! - payload.iat!).toBe(60)
  })
})

describe("botGet", () => {
  it("sends the token and only the string query values", async () => {
    fetchMock.mockResolvedValue(reply(200, { total: 0 }))
    const result = await botGet(session, "/trackings", { q: "acme", page: "2", junk: ["a", "b"], none: undefined })

    expect(result).toEqual({ ok: true, data: { total: 0 } })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe("http://bot:7060/admin/trackings?q=acme&page=2")
    expect(init.headers.authorization).toMatch(/^Bearer ey/)
  })

  it("says the bot could not be reached when the request never lands", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"))
    expect(await botGet(session, "/overview")).toEqual({
      ok: false,
      status: null,
      error: "The bot could not be reached. Check that it is running.",
    })
  })

  it("keeps the bot's status, so a page can tell a missing record from an outage", async () => {
    fetchMock.mockResolvedValue(reply(404, { error: "No such tracking" }))
    expect(await botGet(session, "/trackings/9")).toEqual({ ok: false, status: 404, error: "No such tracking" })
  })
})

describe("refusal", () => {
  it("points a rejected token or admin at the setting that differs", () => {
    expect(refusal(401, "Invalid token")).toContain("CONSOLE_API_SECRET")
    expect(refusal(403, "Not an admin")).toContain("CONSOLE_ADMIN_EMAILS")
    expect(refusal(404, "Not found")).toContain("BOT_URL")
  })

  it("passes the bot's own words through otherwise", () => {
    expect(refusal(400, "Nothing to stop.")).toBe("Nothing to stop.")
    expect(refusal(502, undefined)).toBe("The bot answered 502.")
  })
})

describe("botAction", () => {
  it("returns a refusal as an answer the admin reads, not a throw", async () => {
    fetchMock.mockResolvedValue(reply(400, { error: "Stop at most 500 at once." }))
    expect(await botAction(session, "/trackings/stop", { ids: [] })).toEqual({
      ok: false,
      message: "Stop at most 500 at once.",
    })
  })
})

import { ADMIN_JWT_AUDIENCE } from "@mitten/wire"
import { jwtVerify } from "jose"

import { callBot, mintToken, refusal } from "@/bot-api"
import { readConfig } from "@/config"

const config = readConfig({
  MITTEN_BOT_URL: "http://bot.test",
  CONSOLE_API_SECRET: "s".repeat(32),
  MITTEN_ADMIN_EMAIL: "admin@example.com",
  MITTEN_ADMIN_SLACK_ID: "U0123ABCD",
})

const fetchMock = jest.fn()
beforeEach(() => {
  global.fetch = fetchMock as unknown as typeof fetch
})

const answer = (status: number, body: unknown) =>
  fetchMock.mockResolvedValueOnce({ ok: status < 400, status, json: async () => body })

describe("mintToken", () => {
  it("signs the token the bot's requireConsoleAdmin accepts", async () => {
    const { payload } = await jwtVerify(await mintToken(config), new TextEncoder().encode("s".repeat(32)), {
      audience: ADMIN_JWT_AUDIENCE,
    })
    expect(payload).toMatchObject({ email: "admin@example.com", sub: "U0123ABCD" })
    expect(payload.exp! - payload.iat!).toBe(60)
  })
})

describe("callBot", () => {
  it("calls /admin with a fresh token and the query, skipping empty values", async () => {
    answer(200, { rows: [] })
    const result = await callBot(config, {
      method: "GET",
      path: "/trackings",
      query: { status: "TRACKING", q: "", page: 2, channel: undefined },
    })
    expect(result).toEqual({ ok: true, data: { rows: [] } })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe("http://bot.test/admin/trackings?status=TRACKING&page=2")
    expect(init.headers.authorization).toMatch(/^Bearer ey/)
    expect(init.body).toBeUndefined()
  })

  it("sends a body as JSON", async () => {
    answer(200, { ok: true, message: "Stopped." })
    await callBot(config, { method: "POST", path: "/trackings/stop", body: { ids: [1, 2] } })
    const [, init] = fetchMock.mock.calls[0]
    expect(init.headers["content-type"]).toBe("application/json")
    expect(init.body).toBe('{"ids":[1,2]}')
  })

  it("explains a refusal", async () => {
    answer(403, { error: "Not an admin" })
    expect(await callBot(config, { method: "GET", path: "/status" })).toEqual({
      ok: false,
      error: refusal(403, "Not an admin"),
    })
  })

  it("says when the bot cannot be reached", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"))
    const result = await callBot(config, { method: "GET", path: "/status" })
    expect(result).toEqual({ ok: false, error: expect.stringContaining("could not be reached at http://bot.test") })
  })
})

describe("refusal", () => {
  it("names the setting to fix", () => {
    expect(refusal(401, "Invalid token")).toContain("CONSOLE_API_SECRET")
    expect(refusal(403, "Not an admin")).toContain("CONSOLE_ADMIN_EMAILS")
    expect(refusal(404, "Not found")).toContain("MITTEN_BOT_URL")
    expect(refusal(404, "No such tracking")).toBe("No such tracking")
  })
})

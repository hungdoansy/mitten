jest.mock("@/services/admin/admins", () => ({ noteAdminSeen: jest.fn() }))
import { ADMIN_JWT_AUDIENCE } from "@mitten/wire"
import type express from "express"
import { SignJWT } from "jose"

import { config } from "@/config"
import { actorOf, requireConsoleAdmin } from "@/http/admin/auth"

const SECRET = "s".repeat(32)
const key = (secret = SECRET) => new TextEncoder().encode(secret)

async function token(
  claims: Record<string, unknown> = { email: "Admin@Example.com" },
  opts: { secret?: string; audience?: string; expiresIn?: string | number; issuedAt?: number; sub?: string | null } = {}
) {
  const jwt = new SignJWT(claims).setProtectedHeader({ alg: "HS256" }).setAudience(opts.audience ?? ADMIN_JWT_AUDIENCE)
  if (opts.sub !== null) jwt.setSubject(opts.sub ?? "U1")
  jwt.setIssuedAt(opts.issuedAt).setExpirationTime(opts.expiresIn ?? "60s")
  return jwt.sign(key(opts.secret))
}

/** Runs the middleware and resolves with the status it answered, or "next" when it let the request through. */
function run(authorization?: string) {
  return new Promise<{ outcome: number | "next"; res: express.Response }>((resolve) => {
    const res = { locals: {} } as express.Response
    res.status = jest.fn((code: number) => {
      res.json = jest.fn(() => {
        resolve({ outcome: code, res })
        return res
      })
      return res
    })
    const req = { headers: authorization ? { authorization } : {} } as express.Request
    requireConsoleAdmin()(req, res, () => resolve({ outcome: "next", res }))
  })
}

beforeEach(() => {
  config.console.apiSecret = SECRET
  config.console.adminEmails = ["admin@example.com"]
})

describe("requireConsoleAdmin", () => {
  it("answers 404 when no console is configured, token or not", async () => {
    config.console.apiSecret = ""
    expect((await run(`Bearer ${await token()}`)).outcome).toBe(404)
  })

  it("lets a fresh token for a listed admin through, with the actor on res.locals", async () => {
    const { outcome, res } = await run(`Bearer ${await token()}`)
    expect(outcome).toBe("next")
    expect(actorOf(res)).toEqual({ slackUserId: "U1", email: "admin@example.com" })
  })

  it.each([
    ["no header", undefined],
    ["another scheme", "Basic abc"],
    ["garbage", "Bearer not-a-jwt"],
  ])("answers 401 for %s", async (_label, header) => {
    expect((await run(header)).outcome).toBe(401)
  })

  it("answers 401 for a token signed with another secret", async () => {
    expect((await run(`Bearer ${await token(undefined, { secret: "x".repeat(32) })}`)).outcome).toBe(401)
  })

  it("answers 401 for a token meant for another audience", async () => {
    expect((await run(`Bearer ${await token(undefined, { audience: "elsewhere" })}`)).outcome).toBe(401)
  })

  it("answers 401 for an expired token", async () => {
    const issuedAt = Math.floor(Date.now() / 1000) - 600
    const jwt = await token(undefined, { issuedAt, expiresIn: issuedAt + 60 })
    expect((await run(`Bearer ${jwt}`)).outcome).toBe(401)
  })

  it("answers 401 for a token minted to live longer than a request", async () => {
    const issuedAt = Math.floor(Date.now() / 1000) - 300
    expect((await run(`Bearer ${await token(undefined, { issuedAt, expiresIn: "1h" })}`)).outcome).toBe(401)
  })

  it("answers 401 for a token without a subject", async () => {
    expect((await run(`Bearer ${await token(undefined, { sub: null })}`)).outcome).toBe(401)
  })

  it("answers 403 for an email the bot does not list", async () => {
    expect((await run(`Bearer ${await token({ email: "someone@example.com" })}`)).outcome).toBe(403)
  })

  it("answers 403 for a token with no email", async () => {
    expect((await run(`Bearer ${await token({})}`)).outcome).toBe(403)
  })
})

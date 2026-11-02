jest.mock("@/services/admin/admins", () => ({ noteAdminSeen: jest.fn() }))
const mockServices = {
  listTrackings: jest.fn(),
  trackingDetail: jest.fn(),
  listAccounts: jest.fn(),
  listAudit: jest.fn(),
  healthReport: jest.fn(),
  runAdminAction: jest.fn(),
  recordAudit: jest.fn(),
}
jest.mock("@/services/admin/trackings", () => ({
  MAX_STOP_BATCH: 500,
  listTrackings: (...args: unknown[]) => mockServices.listTrackings(...args),
  trackingDetail: (...args: unknown[]) => mockServices.trackingDetail(...args),
}))
jest.mock("@/services/admin/accounts", () => ({ listAccounts: (...a: unknown[]) => mockServices.listAccounts(...a) }))
jest.mock("@/services/admin/audit", () => ({
  listAudit: (...a: unknown[]) => mockServices.listAudit(...a),
  recordAudit: (...a: unknown[]) => mockServices.recordAudit(...a),
}))
jest.mock("@/services/admin/actions", () => ({
  runAdminAction: (...a: unknown[]) => mockServices.runAdminAction(...a),
}))
jest.mock("@/services/queue", () => ({ queueService: { queueByName: jest.fn() } }))
const mockPause = { pause: jest.fn(), resume: jest.fn(), state: jest.fn() }
jest.mock("@/services/pause", () => ({ pauseService: mockPause }))
jest.mock("@/services/admin/status", () => ({ healthReport: (...a: unknown[]) => mockServices.healthReport(...a) }))
jest.mock("@/services/admin/overview", () => ({ overview: jest.fn() }))
jest.mock("@/services/admin/setup", () => ({ setup: jest.fn() }))
jest.mock("@/services/admin/usage", () => ({ usage: jest.fn() }))
const mockQueueCounts = jest.fn()
jest.mock("@/services/admin/queues", () => ({ queueCounts: () => mockQueueCounts() }))
jest.mock("@/utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

import type http from "node:http"
import type { AddressInfo } from "node:net"

import { ADMIN_JWT_AUDIENCE } from "@mitten/wire"
import express from "express"
import { SignJWT } from "jose"

import { config } from "@/config"
import { adminRouter } from "@/http/admin"

const SECRET = "s".repeat(32)
let server: http.Server
let base = ""

beforeAll(async () => {
  const app = express()
  app.use("/admin", adminRouter())
  server = app.listen(0)
  await new Promise((resolve) => server.once("listening", resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(() => new Promise((resolve) => server.close(resolve)))

beforeEach(() => {
  config.console.apiSecret = SECRET
  config.console.adminEmails = ["admin@example.com"]
  for (const fn of Object.values(mockServices)) fn.mockReset().mockResolvedValue({ ok: true })
})

async function call(path: string, init: { method?: string; body?: unknown } = {}) {
  const token = await new SignJWT({ email: "admin@example.com" })
    .setProtectedHeader({ alg: "HS256" })
    .setAudience(ADMIN_JWT_AUDIENCE)
    .setSubject("U1")
    .setIssuedAt()
    .setExpirationTime("60s")
    .sign(new TextEncoder().encode(SECRET))
  const res = await fetch(`${base}/admin${path}`, {
    method: init.method ?? "GET",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  })
  return { status: res.status, body: (await res.json()) as unknown }
}

describe("adminRouter reads", () => {
  it("refuses a request without a token before any service runs", async () => {
    const res = await fetch(`${base}/admin/health`)
    expect(res.status).toBe(401)
    expect(mockServices.healthReport).not.toHaveBeenCalled()
  })

  it("parses the trackings filter before it reaches the service", async () => {
    await call("/trackings?q=Acme/API%2312&provider=GITLAB&channel=C1&status=tracking&quiet=1&page=3&size=25")
    expect(mockServices.listTrackings).toHaveBeenCalledWith({
      query: { kind: "pr", repoPath: "acme/api", number: 12 },
      provider: "GITLAB",
      channel: "C1",
      status: "TRACKING",
      quiet: true,
      stale: false,
      page: 3,
      size: 25,
    })
  })

  it("drops filter values it does not recognize instead of passing them on", async () => {
    await call("/trackings?provider=bitbucket&channel=c1;drop&status=MERGED&size=7&page=-1&q[x]=1")
    expect(mockServices.listTrackings).toHaveBeenCalledWith(
      expect.objectContaining({ query: null, provider: null, channel: null, status: null, page: 1, size: 10 })
    )
  })

  it("answers 404 for a malformed or missing tracking", async () => {
    expect((await call("/trackings/abc")).status).toBe(404)
    mockServices.trackingDetail.mockResolvedValue(null)
    expect((await call("/trackings/9")).status).toBe(404)
    expect(mockServices.trackingDetail).toHaveBeenCalledWith(9)
  })

  it("only passes an audit action the log knows", async () => {
    await call("/audit?action=toString&outcome=maybe")
    expect(mockServices.listAudit).toHaveBeenCalledWith(expect.objectContaining({ action: null, outcome: null }))
    await call("/audit?action=stop_tracking&outcome=failed&actor=a%40b.c")
    expect(mockServices.listAudit).toHaveBeenLastCalledWith(
      expect.objectContaining({ action: "stop_tracking", outcome: "failed", actor: "a@b.c" })
    )
  })

  it("answers 500 without the error's text when a service throws", async () => {
    mockServices.healthReport.mockRejectedValue(new Error("connection string postgres://secret"))
    const { status, body } = await call("/health")
    expect(status).toBe(500)
    expect(JSON.stringify(body)).not.toContain("secret")
  })

  it("reports the sidebar's status, with failed jobs unknown when Redis cannot be read", async () => {
    mockPause.state.mockResolvedValue(null)
    mockQueueCounts.mockResolvedValue([{ failed: 2 }, { failed: 1 }])
    expect((await call("/status")).body).toEqual({ paused: null, failedJobs: 3 })
    mockQueueCounts.mockRejectedValue(new Error("redis down"))
    expect((await call("/status")).body).toEqual({ paused: null, failedJobs: null })
  })

  it("answers 404 for an unknown path", async () => {
    expect((await call("/nope")).status).toBe(404)
  })
})

describe("adminRouter writes", () => {
  it("stops trackings in the token's name and audits the answer", async () => {
    mockServices.runAdminAction.mockResolvedValue({ ok: true, message: "Stopped 2 trackings." })
    const { status, body } = await call("/trackings/stop", { method: "POST", body: { ids: [4, 5] } })

    expect(status).toBe(200)
    expect(body).toEqual({ ok: true, message: "Stopped 2 trackings." })
    expect(mockServices.runAdminAction).toHaveBeenCalledWith(
      { type: "stop_tracking", trackingIds: [4, 5], actorSlackUserId: "U1" },
      expect.anything()
    )
    expect(mockServices.recordAudit).toHaveBeenCalledWith(
      { slackUserId: "U1", email: "admin@example.com" },
      { action: "stop_tracking", target: "tracking 4, 5", ok: true, message: "Stopped 2 trackings." }
    )
  })

  it.each([
    ["no ids", {}],
    ["an empty list", { ids: [] }],
    ["a non-integer id", { ids: [1, "2"] }],
    ["a negative id", { ids: [-1] }],
    ["too many ids", { ids: Array.from({ length: 501 }, (_, i) => i + 1) }],
  ])("refuses to stop %s without running or auditing anything", async (_label, body) => {
    expect((await call("/trackings/stop", { method: "POST", body })).status).toBe(400)
    expect(mockServices.runAdminAction).not.toHaveBeenCalled()
    expect(mockServices.recordAudit).not.toHaveBeenCalled()
  })

  it("answers 404 for an unlink or retry that names nothing valid", async () => {
    expect((await call("/accounts/0/unlink", { method: "POST" })).status).toBe(404)
    expect((await call("/queues/bad%20name/retry", { method: "POST" })).status).toBe(404)
    expect((await call("/queues/reactions/jobs/a%20b/retry", { method: "POST" })).status).toBe(404)
    expect(mockServices.runAdminAction).not.toHaveBeenCalled()
  })

  it("retries one job of a named queue", async () => {
    await call("/queues/slack-channel-C1/jobs/42/retry", { method: "POST" })
    expect(mockServices.runAdminAction).toHaveBeenCalledWith(
      { type: "retry_job", queue: "slack-channel-C1", jobId: "42" },
      expect.anything()
    )
  })

  it("pauses and resumes in the token's name, and audits both", async () => {
    expect((await call("/pause", { method: "POST" })).status).toBe(200)
    expect(mockPause.pause).toHaveBeenCalledWith({ slackUserId: "U1", email: "admin@example.com" })
    await call("/resume", { method: "POST" })
    expect(mockPause.resume).toHaveBeenCalled()
    expect(mockServices.recordAudit.mock.calls.map((c) => c[1].action)).toEqual(["pause", "resume"])
  })

  it("does not claim a pause that failed to save", async () => {
    mockPause.pause.mockRejectedValueOnce(new Error("db down"))
    expect((await call("/pause", { method: "POST" })).status).toBe(500)
    expect(mockServices.recordAudit).not.toHaveBeenCalled()
  })
})

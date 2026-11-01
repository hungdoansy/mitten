const mockAdapterFor = jest.fn()
jest.mock("@/providers/registry", () => ({ adapterFor: (kind: string) => mockAdapterFor(kind) }))
jest.mock("@/services/queue", () => ({ queueService: { addWebhookJob: jest.fn() } }))
const mockRedisSet = jest.fn()
jest.mock("@/services/redis", () => ({ redisService: { set: (...args: unknown[]) => mockRedisSet(...args) } }))
const mockIsPaused = jest.fn()
jest.mock("@/services/pause", () => ({ pauseService: { isPaused: () => mockIsPaused() } }))
jest.mock("@/utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

import type express from "express"

import { handleProviderWebhook, toRawHeaders } from "@/http/routes/webhooks"
import { queueService } from "@/services/queue"

const addWebhookJob = queueService.addWebhookJob as jest.Mock

function response() {
  const res = { status: jest.fn(), json: jest.fn() }
  res.status.mockReturnValue(res)
  return res
}

function request(body: unknown, headers: Record<string, string | string[]> = {}) {
  return { body, headers } as unknown as express.Request
}

describe("handleProviderWebhook", () => {
  const verifyWebhook = jest.fn()

  beforeEach(() => {
    verifyWebhook.mockReset()
    addWebhookJob.mockReset()
    mockIsPaused.mockReset().mockResolvedValue(false)
    mockAdapterFor.mockReset().mockReturnValue({ kind: "github", verifyWebhook, parseHeaders: ["x-github-event"] })
  })

  it("enqueues a verified delivery with its provider, raw body and headers", async () => {
    verifyWebhook.mockReturnValue(true)
    const res = response()
    const body = Buffer.from('{"action":"opened"}')

    await handleProviderWebhook("github")(request(body, { "x-github-event": "pull_request" }), res as never)

    expect(res.status).toHaveBeenCalledWith(200)
    expect(addWebhookJob).toHaveBeenCalledWith("github", {
      headers: { "x-github-event": "pull_request" },
      rawBody: body,
    })
  })

  it("acknowledges and drops a verified delivery while paused", async () => {
    verifyWebhook.mockReturnValue(true)
    mockIsPaused.mockResolvedValue(true)
    const res = response()

    await handleProviderWebhook("github")(request(Buffer.from("{}")), res as never)

    expect(res.status).toHaveBeenCalledWith(200)
    expect(addWebhookJob).not.toHaveBeenCalled()
  })

  it("still refuses a forged delivery while paused", async () => {
    verifyWebhook.mockReturnValue(false)
    mockIsPaused.mockResolvedValue(true)
    const res = response()
    await handleProviderWebhook("github")(request(Buffer.from("{}")), res as never)
    expect(res.status).toHaveBeenCalledWith(401)
  })

  it("enqueues only the headers the parser reads, never the secret-bearing ones", async () => {
    verifyWebhook.mockReturnValue(true)
    const body = Buffer.from("{}")

    await handleProviderWebhook("github")(
      request(body, { "x-github-event": "pull_request", "x-hub-signature-256": "sha256=abc", cookie: "c" }),
      response() as never
    )

    expect(addWebhookJob.mock.calls[0][1].headers).toEqual({ "x-github-event": "pull_request" })
  })

  it("answers 401 and enqueues nothing when verification fails", async () => {
    verifyWebhook.mockReturnValue(false)
    const res = response()

    await handleProviderWebhook("github")(request(Buffer.from("{}")), res as never)

    expect(res.status).toHaveBeenCalledWith(401)
    expect(addWebhookJob).not.toHaveBeenCalled()
  })

  it("rejects a body the raw parser skipped without trying to verify it", async () => {
    const res = response()

    await handleProviderWebhook("github")(request({ parsed: true }), res as never)

    expect(res.status).toHaveBeenCalledWith(401)
    expect(verifyWebhook).not.toHaveBeenCalled()
  })

  it("notes when a verified webhook arrived, for the console's health page", async () => {
    verifyWebhook.mockReturnValue(true)
    mockRedisSet.mockReset()

    await handleProviderWebhook("github")(request(Buffer.from("{}")), response() as never)

    expect(mockRedisSet).toHaveBeenCalledWith("webhook_last:github:accepted", expect.stringMatching(/^\d+$/))
  })

  it("notes a rejected webhook separately, so a broken secret shows", async () => {
    verifyWebhook.mockReturnValue(false)
    mockRedisSet.mockReset()

    await handleProviderWebhook("github")(request(Buffer.from("{}")), response() as never)

    expect(mockRedisSet).toHaveBeenCalledWith("webhook_last:github:rejected", expect.any(String))
    expect(mockRedisSet).not.toHaveBeenCalledWith("webhook_last:github:accepted", expect.anything())
  })

  it("answers 404 for a provider that is not enabled", async () => {
    mockAdapterFor.mockReturnValue(undefined)
    const res = response()

    await handleProviderWebhook("gitlab")(request(Buffer.from("{}")), res as never)

    expect(res.status).toHaveBeenCalledWith(404)
    expect(addWebhookJob).not.toHaveBeenCalled()
  })
})

describe("toRawHeaders", () => {
  it("drops a header Express collected as an array, so a doubled signature fails closed", () => {
    expect(toRawHeaders({ "x-hub-signature-256": ["a", "b"], "x-github-event": "push" })).toEqual({
      "x-hub-signature-256": undefined,
      "x-github-event": "push",
    })
  })
})

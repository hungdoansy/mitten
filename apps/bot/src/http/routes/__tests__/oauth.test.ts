const mockAdapterFor = jest.fn()
jest.mock("@/providers/registry", () => ({ adapterFor: (kind: string) => mockAdapterFor(kind) }))
const mockLinking = {
  consumeOAuthState: jest.fn(),
  beginLink: jest.fn(),
  confirmLink: jest.fn(),
  cancelLink: jest.fn(),
}
jest.mock("@/services/linking", () => mockLinking)
const mockSendSuccess = jest.fn()
jest.mock("@/services/slack", () => ({ slackService: { sendConnectionSuccessMessage: mockSendSuccess } }))
jest.mock("@/utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

import type express from "express"

import { handleLinkConfirm, handleOAuthCallback } from "@/http/routes/oauth"

function response() {
  const res = { status: jest.fn(), json: jest.fn(), send: jest.fn(), set: jest.fn() }
  res.status.mockReturnValue(res)
  return res
}

const request = (provider: string, query: Record<string, string> = { code: "c1", state: "s1" }) =>
  ({ params: { provider }, query }) as unknown as express.Request
const post = (provider: string, body: Record<string, string>) =>
  ({ params: { provider }, body }) as unknown as express.Request

const PENDING = "a".repeat(64)

beforeEach(() => {
  mockAdapterFor.mockReset().mockReturnValue({ oauth: {} })
  mockLinking.consumeOAuthState.mockReset().mockResolvedValue("U1")
  mockLinking.beginLink
    .mockReset()
    .mockResolvedValue({ pendingId: PENDING, username: "bea", slackUserId: "U1", slackName: "Bea <Lee>" })
  mockLinking.confirmLink.mockReset().mockResolvedValue({ slackUserId: "U1", username: "bea" })
  mockLinking.cancelLink.mockReset()
  mockSendSuccess.mockReset()
})

describe("handleOAuthCallback", () => {
  it("stores nothing yet: it asks the person to confirm the Slack user the link goes to", async () => {
    const res = response()
    await handleOAuthCallback(request("gitlab"), res as never)

    expect(mockLinking.consumeOAuthState).toHaveBeenCalledWith("s1", "gitlab")
    expect(mockLinking.beginLink).toHaveBeenCalledWith("gitlab", "c1", "U1")
    expect(mockLinking.confirmLink).not.toHaveBeenCalled()
    expect(mockSendSuccess).not.toHaveBeenCalled()
    const page: string = res.send.mock.calls[0][0]
    expect(page).toContain("Bea &lt;Lee&gt; (U1)")
    expect(page).toContain("@bea")
    expect(page).toContain(`value="${PENDING}"`)
    expect(page).toContain('method="post" action="confirm"')
  })

  it("forbids framing, caching and a Referer carrying the code", async () => {
    const res = response()
    await handleOAuthCallback(request("github"), res as never)
    const headers = res.set.mock.calls[0][0]
    expect(headers["Content-Security-Policy"]).toContain("frame-ancestors 'none'")
    expect(headers["X-Frame-Options"]).toBe("DENY")
    expect(headers["Cache-Control"]).toBe("no-store")
    expect(headers["Referrer-Policy"]).toBe("no-referrer")
  })

  it("answers 404 for a provider without linking", async () => {
    mockAdapterFor.mockReturnValue({})
    const res = response()
    await handleOAuthCallback(request("gitlab"), res as never)
    expect(res.status).toHaveBeenCalledWith(404)
    expect(mockLinking.consumeOAuthState).not.toHaveBeenCalled()
  })

  it("answers 404 for a provider it does not know", async () => {
    const res = response()
    await handleOAuthCallback(request("bitbucket"), res as never)
    expect(res.status).toHaveBeenCalledWith(404)
  })

  it("answers 400 and links nothing for an invalid or replayed state", async () => {
    mockLinking.consumeOAuthState.mockResolvedValue(null)
    const res = response()
    await handleOAuthCallback(request("github"), res as never)
    expect(res.status).toHaveBeenCalledWith(400)
    expect(mockLinking.beginLink).not.toHaveBeenCalled()
  })

  it("answers 400 when the code or state is missing", async () => {
    const res = response()
    await handleOAuthCallback(request("github", { code: "c1" }), res as never)
    expect(res.status).toHaveBeenCalledWith(400)
  })

  it("shows the failure page when the exchange fails", async () => {
    mockLinking.beginLink.mockRejectedValue(new Error("bad code"))
    const res = response()
    await handleOAuthCallback(request("github"), res as never)
    expect(res.status).toHaveBeenCalledWith(500)
  })
})

describe("handleLinkConfirm", () => {
  it("links on Connect and tells the user", async () => {
    const res = response()
    await handleLinkConfirm(post("github", { pending: PENDING, decision: "confirm" }), res as never)
    expect(mockLinking.confirmLink).toHaveBeenCalledWith("github", PENDING)
    expect(mockSendSuccess).toHaveBeenCalledWith("U1", "github", "bea")
    expect(res.send.mock.calls[0][0]).toContain("Success")
  })

  it("links nothing on Cancel, and drops the pending link", async () => {
    const res = response()
    await handleLinkConfirm(post("github", { pending: PENDING, decision: "cancel" }), res as never)
    expect(mockLinking.cancelLink).toHaveBeenCalledWith("github", PENDING)
    expect(mockLinking.confirmLink).not.toHaveBeenCalled()
    expect(mockSendSuccess).not.toHaveBeenCalled()
  })

  it("answers 400 for an expired or used pending link", async () => {
    mockLinking.confirmLink.mockResolvedValue(null)
    const res = response()
    await handleLinkConfirm(post("github", { pending: PENDING, decision: "confirm" }), res as never)
    expect(res.status).toHaveBeenCalledWith(400)
    expect(mockSendSuccess).not.toHaveBeenCalled()
  })
})

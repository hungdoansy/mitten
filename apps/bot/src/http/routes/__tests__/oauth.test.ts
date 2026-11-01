const mockAdapterFor = jest.fn()
jest.mock("@/providers/registry", () => ({ adapterFor: (kind: string) => mockAdapterFor(kind) }))
const mockLinking = { consumeOAuthState: jest.fn(), completeLink: jest.fn() }
jest.mock("@/services/linking", () => mockLinking)
const mockSendSuccess = jest.fn()
jest.mock("@/services/slack", () => ({ slackService: { sendConnectionSuccessMessage: mockSendSuccess } }))
jest.mock("@/utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

import type express from "express"

import { handleOAuthCallback } from "@/http/routes/oauth"

function response() {
  const res = { status: jest.fn(), json: jest.fn(), send: jest.fn() }
  res.status.mockReturnValue(res)
  return res
}

const request = (provider: string, query: Record<string, string> = { code: "c1", state: "s1" }) =>
  ({ params: { provider }, query }) as unknown as express.Request

beforeEach(() => {
  mockAdapterFor.mockReset().mockReturnValue({ oauth: {} })
  mockLinking.consumeOAuthState.mockReset().mockResolvedValue("U1")
  mockLinking.completeLink.mockReset().mockResolvedValue("bea")
  mockSendSuccess.mockReset()
})

describe("handleOAuthCallback", () => {
  it("links the account for the provider in the path and tells the user", async () => {
    const res = response()
    await handleOAuthCallback(request("gitlab"), res as never)

    expect(mockLinking.consumeOAuthState).toHaveBeenCalledWith("s1", "gitlab")
    expect(mockLinking.completeLink).toHaveBeenCalledWith("gitlab", "c1", "U1")
    expect(mockSendSuccess).toHaveBeenCalledWith("U1", "gitlab", "bea")
    expect(res.send.mock.calls[0][0]).toContain("GitLab")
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
    expect(mockLinking.completeLink).not.toHaveBeenCalled()
  })

  it("answers 400 when the code or state is missing", async () => {
    const res = response()
    await handleOAuthCallback(request("github", { code: "c1" }), res as never)
    expect(res.status).toHaveBeenCalledWith(400)
  })

  it("shows the failure page when the exchange fails", async () => {
    mockLinking.completeLink.mockRejectedValue(new Error("bad code"))
    const res = response()
    await handleOAuthCallback(request("github"), res as never)
    expect(res.status).toHaveBeenCalledWith(500)
    expect(mockSendSuccess).not.toHaveBeenCalled()
  })
})

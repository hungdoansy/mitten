const mockSender = { postEphemeral: jest.fn(), post: jest.fn(), delete: jest.fn(), publishHome: jest.fn() }
jest.mock("@/services/slack/sender", () => ({ slackSender: mockSender }))
const mockLinking = { linkableProviders: jest.fn(), linkedAccounts: jest.fn() }
jest.mock("@/services/linking", () => mockLinking)
const mockSetnx = jest.fn()
jest.mock("@/services/redis", () => ({ redisService: { setnx: mockSetnx } }))
jest.mock("@/utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

import { nudgeUnlinkedPoster, providersToNudge } from "@/services/slack/link-nudge"

describe("providersToNudge", () => {
  it("suggests each linkable, unlinked provider once, in order", () => {
    expect(providersToNudge(["gitlab", "github", "gitlab"], new Set(["github", "gitlab"]), new Set())).toEqual([
      "gitlab",
      "github",
    ])
  })

  it("skips providers already linked or without OAuth", () => {
    expect(providersToNudge(["github", "gitlab"], new Set(["github"]), new Set(["github"]))).toEqual([])
  })
})

describe("nudgeUnlinkedPoster", () => {
  const postEphemeral = mockSender.postEphemeral

  beforeEach(() => {
    postEphemeral.mockReset()
    mockSetnx.mockReset().mockResolvedValue(true)
    mockLinking.linkableProviders.mockReset().mockReturnValue(["github"])
    mockLinking.linkedAccounts.mockReset().mockResolvedValue(new Map())
  })

  it("nudges an unlinked poster with a link button for that provider, marked once forever", async () => {
    await nudgeUnlinkedPoster("C1", "U1", ["github"])

    expect(mockSetnx).toHaveBeenCalledWith("link_nudged:github:U1", "1")
    expect(postEphemeral).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(postEphemeral.mock.calls[0][0].blocks)).toContain('"value":"github"')
  })

  it("does not nudge again once the marker exists", async () => {
    mockSetnx.mockResolvedValue(false)
    await nudgeUnlinkedPoster("C1", "U1", ["github"])
    expect(postEphemeral).not.toHaveBeenCalled()
  })

  it("does not nudge when the provider has no OAuth here", async () => {
    mockLinking.linkableProviders.mockReturnValue([])
    await nudgeUnlinkedPoster("C1", "U1", ["github"])
    expect(mockSetnx).not.toHaveBeenCalled()
    expect(postEphemeral).not.toHaveBeenCalled()
  })

  it("does not nudge a poster who already linked", async () => {
    mockLinking.linkedAccounts.mockResolvedValue(new Map([["github", {}]]))
    await nudgeUnlinkedPoster("C1", "U1", ["github"])
    expect(postEphemeral).not.toHaveBeenCalled()
  })

  it("swallows a failure: a nudge must never break tracking", async () => {
    mockLinking.linkedAccounts.mockRejectedValue(new Error("db down"))
    await expect(nudgeUnlinkedPoster("C1", "U1", ["github"])).resolves.toBeUndefined()
  })
})

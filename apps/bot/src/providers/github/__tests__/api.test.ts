jest.mock("@/services/redis", () => ({
  redisService: { get: jest.fn(), set: jest.fn() },
}))

import { getGithubPr } from "@/providers/github/api"
import { redisService } from "@/services/redis"

describe("getGithubPr", () => {
  const redisGet = redisService.get as jest.Mock
  let fetchMock: jest.Mock

  const ref = {
    kind: "github" as const,
    host: "github.com",
    repoPath: "acme/api",
    number: 12,
    url: "https://github.com/acme/api/pull/12",
  }
  const reply = (status: number, body: unknown = {}) => ({ ok: status < 300, status, json: async () => body })

  beforeEach(() => {
    // A cached installation token short-circuits the JWT exchange, so these tests exercise the
    // lookup and the state mapping rather than crypto.
    redisGet.mockReset().mockResolvedValue("ghs_cached")
    fetchMock = jest.fn()
    global.fetch = fetchMock as unknown as typeof fetch
  })

  it("reads the PR with the owner's installation token", async () => {
    fetchMock.mockResolvedValue(
      reply(200, { title: "Fix login", state: "open", draft: true, user: { id: 7, login: "alice" } })
    )

    await expect(getGithubPr(ref)).resolves.toEqual({
      ref,
      title: "Fix login",
      state: "open",
      draft: true,
      author: { providerUserId: "7", username: "alice" },
    })
    expect(redisGet).toHaveBeenCalledWith("github_app_token:acme")
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe("https://api.github.com/repos/acme/api/pulls/12")
    expect(init.headers.Authorization).toBe("Bearer ghs_cached")
  })

  it("reports a merged PR as merged, not closed", async () => {
    fetchMock.mockResolvedValue(reply(200, { title: "t", state: "closed", merged: true, user: { id: 1, login: "a" } }))
    await expect(getGithubPr(ref)).resolves.toEqual(expect.objectContaining({ state: "merged" }))
  })

  it("reports an unmerged closed PR as closed", async () => {
    fetchMock.mockResolvedValue(reply(200, { title: "t", state: "closed", merged: false, user: { id: 1, login: "a" } }))
    await expect(getGithubPr(ref)).resolves.toEqual(expect.objectContaining({ state: "closed" }))
  })

  it.each([404, 403])("answers null for a %i — the App cannot see it", async (status) => {
    fetchMock.mockResolvedValue(reply(status))
    await expect(getGithubPr(ref)).resolves.toBeNull()
  })

  it("throws on any other failure, for the caller to decide", async () => {
    fetchMock.mockResolvedValue(reply(502))
    await expect(getGithubPr(ref)).rejects.toThrow("502")
  })
})

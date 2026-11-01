import { getMergeRequest } from "@/providers/gitlab/api"

const cfg = { baseUrl: "https://gitlab.acme.io", token: "glpat-x" }
const ref = {
  kind: "gitlab" as const,
  host: "gitlab.acme.io",
  repoPath: "platform/backend/api",
  number: 7,
  url: "https://gitlab.acme.io/platform/backend/api/-/merge_requests/7",
}
const reply = (status: number, body: unknown = {}) => ({ ok: status < 300, status, json: async () => body })

describe("getMergeRequest", () => {
  let fetchMock: jest.Mock

  beforeEach(() => {
    fetchMock = jest.fn()
    global.fetch = fetchMock as unknown as typeof fetch
  })

  it("reads the MR by URL-encoded project path and iid, with the access token", async () => {
    fetchMock.mockResolvedValue(
      reply(200, { title: "Add cache", state: "opened", draft: false, author: { id: 3, username: "bea" } })
    )

    await expect(getMergeRequest(cfg, ref)).resolves.toEqual({
      ref,
      title: "Add cache",
      state: "open",
      draft: false,
      author: { providerUserId: "3", username: "bea" },
    })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe("https://gitlab.acme.io/api/v4/projects/platform%2Fbackend%2Fapi/merge_requests/7")
    expect(init.headers["PRIVATE-TOKEN"]).toBe("glpat-x")
    expect(init.signal).toBeDefined()
  })

  it.each([
    ["merged", "merged"],
    ["closed", "closed"],
    ["locked", "closed"],
  ])("maps GitLab state %s to %s", async (state, expected) => {
    fetchMock.mockResolvedValue(reply(200, { title: "t", state, author: { id: 1, username: "a" } }))
    await expect(getMergeRequest(cfg, ref)).resolves.toEqual(expect.objectContaining({ state: expected }))
  })

  it("carries the draft flag", async () => {
    fetchMock.mockResolvedValue(
      reply(200, { title: "t", state: "opened", draft: true, author: { id: 1, username: "a" } })
    )
    await expect(getMergeRequest(cfg, ref)).resolves.toEqual(expect.objectContaining({ draft: true }))
  })

  it.each([404, 403])("answers null for a %i — the token cannot see it", async (status) => {
    fetchMock.mockResolvedValue(reply(status))
    await expect(getMergeRequest(cfg, ref)).resolves.toBeNull()
  })

  it("throws on any other failure", async () => {
    fetchMock.mockResolvedValue(reply(500))
    await expect(getMergeRequest(cfg, ref)).rejects.toThrow("500")
  })
})

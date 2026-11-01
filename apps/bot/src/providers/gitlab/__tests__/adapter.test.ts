import { createGitlabAdapter } from "@/providers/gitlab/adapter"

jest.mock("@/utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

const base = { baseUrl: "https://gitlab.acme.io:8443", token: "glpat", webhookSecret: "s3cret" }

describe("createGitlabAdapter", () => {
  it("serves the configured host, keeping a non-default port", () => {
    expect(createGitlabAdapter(base).host).toBe("gitlab.acme.io:8443")
  })

  it("offers linking only when OAuth is configured", () => {
    expect(createGitlabAdapter(base).oauth).toBeUndefined()
    expect(createGitlabAdapter({ ...base, oauth: { clientId: "c", clientSecret: "s" } }).oauth).toBeDefined()
  })

  it("verifies the token and parses an MR merge end to end", () => {
    const adapter = createGitlabAdapter({ ...base, baseUrl: "https://gitlab.acme.io" })
    const body = {
      user: { id: 5, username: "bea" },
      project: { path_with_namespace: "Plat/API", web_url: "https://gitlab.acme.io/Plat/API" },
      object_attributes: { id: 99, iid: 3, action: "merge", url: "https://gitlab.acme.io/Plat/API/-/merge_requests/3" },
    }
    const req = {
      headers: { "x-gitlab-event": "Merge Request Hook", "x-gitlab-token": "s3cret", "x-gitlab-event-uuid": "u1" },
      rawBody: Buffer.from(JSON.stringify(body)),
    }

    expect(adapter.verifyWebhook(req)).toBe(true)
    expect(adapter.parseWebhook(req).events).toEqual([
      expect.objectContaining({ type: "merged", ref: expect.objectContaining({ repoPath: "plat/api", number: 3 }) }),
    ])
    expect(adapter.matchUrls("see https://gitlab.acme.io/plat/api/-/merge_requests/3")).toHaveLength(1)
  })
})

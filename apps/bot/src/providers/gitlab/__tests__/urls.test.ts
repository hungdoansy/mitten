import { matchGitlabMrUrls } from "@/providers/gitlab/urls"

// Trailing segments, Slack markup and casing are in providers/__tests__/contract.test.ts.
describe("matchGitlabMrUrls", () => {
  it("finds an MR in a nested group", () => {
    expect(matchGitlabMrUrls("https://gitlab.com/platform/backend/api/-/merge_requests/12", "gitlab.com")).toEqual([
      {
        kind: "gitlab",
        host: "gitlab.com",
        repoPath: "platform/backend/api",
        number: 12,
        url: "https://gitlab.com/platform/backend/api/-/merge_requests/12",
      },
    ])
  })

  it.each([
    ["a one-segment path", "https://gitlab.com/project/-/merge_requests/1"],
    ["an issue", "https://gitlab.com/g/p/-/issues/1"],
    ["another host", "https://gitlab.acme.io/g/p/-/merge_requests/1"],
    ["a GitHub PR", "https://github.com/g/p/pull/1"],
    ["a number glued to text", "https://gitlab.com/g/p/-/merge_requests/1abc"],
  ])("ignores %s", (_name, text) => {
    expect(matchGitlabMrUrls(text, "gitlab.com")).toEqual([])
  })

  it("matches a self-managed host", () => {
    expect(matchGitlabMrUrls("https://gitlab.acme.io/g/p/-/merge_requests/4", "gitlab.acme.io")).toHaveLength(1)
  })
})

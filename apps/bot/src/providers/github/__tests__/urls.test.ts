import { matchGithubPrUrls } from "@/providers/github/urls"

// Trailing segments, Slack markup and casing are in providers/__tests__/contract.test.ts.
describe("matchGithubPrUrls", () => {
  it("finds a plain PR link", () => {
    expect(matchGithubPrUrls("please review https://github.com/acme/api/pull/12", "github.com")).toEqual([
      {
        kind: "github",
        host: "github.com",
        repoPath: "acme/api",
        number: 12,
        url: "https://github.com/acme/api/pull/12",
      },
    ])
  })

  it("finds every link in order", () => {
    const text = "https://github.com/a/b/pull/1 and https://github.com/c/d/pull/2"
    expect(matchGithubPrUrls(text, "github.com").map((ref) => ref.number)).toEqual([1, 2])
  })

  it.each([
    ["an issue", "https://github.com/acme/api/issues/12"],
    ["another host", "https://gitlab.com/acme/api/pull/12"],
    ["a lookalike host", "https://github.com.evil.io/acme/api/pull/12"],
    ["a number glued to text", "https://github.com/acme/api/pull/12abc"],
  ])("ignores %s", (_name, text) => {
    expect(matchGithubPrUrls(text, "github.com")).toEqual([])
  })

  it("matches only the configured Enterprise host", () => {
    const text = "https://ghe.acme.io/acme/api/pull/5 https://github.com/acme/api/pull/6"
    expect(matchGithubPrUrls(text, "ghe.acme.io").map((ref) => ref.number)).toEqual([5])
  })
})

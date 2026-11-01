import { findUnconfiguredPrHosts } from "@/utils/unconfigured-hosts"

describe("findUnconfiguredPrHosts", () => {
  it("finds a GitLab MR host that has no adapter", () => {
    expect(findUnconfiguredPrHosts("https://gitlab.acme.io/group/api/-/merge_requests/3", ["github.com"])).toEqual([
      "gitlab.acme.io",
    ])
  })

  it("finds a GitHub Enterprise PR host that has no adapter", () => {
    expect(findUnconfiguredPrHosts("<https://ghe.acme.io/acme/api/pull/9|acme/api#9>", ["github.com"])).toEqual([
      "ghe.acme.io",
    ])
  })

  it("ignores hosts that are enabled, case-insensitively", () => {
    expect(findUnconfiguredPrHosts("https://GitHub.com/acme/api/pull/1", ["github.com"])).toEqual([])
  })

  it("reports each host once, in order of appearance", () => {
    const text = "https://b.io/x/y/pull/1 https://a.io/x/-/merge_requests/2 https://b.io/x/y/pull/3"
    expect(findUnconfiguredPrHosts(text, [])).toEqual(["b.io", "a.io"])
  })

  it("ignores links that are not PRs or MRs", () => {
    expect(findUnconfiguredPrHosts("https://gitlab.acme.io/group/api/-/issues/3 https://x.io/a/b", [])).toEqual([])
  })
})

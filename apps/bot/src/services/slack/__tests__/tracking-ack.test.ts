import { ackLine, unconfiguredHostHint } from "@/services/slack/tracking-ack"

const github = {
  kind: "github" as const,
  host: "github.com",
  repoPath: "acme/api",
  number: 12,
  url: "https://github.com/acme/api/pull/12",
}
const gitlab = {
  kind: "gitlab" as const,
  host: "gitlab.com",
  repoPath: "plat/api",
  number: 3,
  url: "https://gitlab.com/plat/api/-/merge_requests/3",
}
const snapshot = (title: string) => title

describe("ackLine", () => {
  it("shows the title when the host could read the PR", () => {
    expect(ackLine(github, snapshot("Fix login"))).toBe(
      "• <https://github.com/acme/api/pull/12|acme/api#12>: Fix login"
    )
  })

  it("says the PR cannot be read when there is no snapshot", () => {
    expect(ackLine(github, null)).toBe(
      "• <https://github.com/acme/api/pull/12|acme/api#12>: _can't read this PR. Is the App/token installed on it?_"
    )
  })

  it("calls it an MR on GitLab", () => {
    expect(ackLine(gitlab, null)).toContain("can't read this MR")
  })

  it("escapes a title that tries to ping the channel", () => {
    expect(ackLine(github, snapshot("ship <!channel>"))).toContain("ship &lt;!channel&gt;")
  })
})

describe("unconfiguredHostHint", () => {
  it("names the host", () => {
    expect(unconfiguredHostHint("gitlab.acme.io")).toBe("mitten isn't set up for gitlab.acme.io on this workspace.")
  })
})

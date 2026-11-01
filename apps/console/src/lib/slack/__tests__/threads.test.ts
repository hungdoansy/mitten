import { channelPermalink, threadPermalink } from "@/lib/slack/threads"

describe("threadPermalink", () => {
  const workspaceId = "T123"

  it("builds an app.slack.com thread deep link", () => {
    expect(threadPermalink({ workspaceId, channelId: "C456", threadTs: "1712345678.000100" })).toBe(
      "https://app.slack.com/client/T123/C456/thread/C456-1712345678.000100"
    )
  })

  it("returns null when the workspace id is unset", () => {
    // It ships empty on purpose. A link with an empty segment would 404 into Slack
    // rather than tell the reader the mapping is unknown.
    expect(threadPermalink({ workspaceId: "", channelId: "C456", threadTs: "1.2" })).toBeNull()
  })

  it("returns null when the PR has no thread yet", () => {
    expect(threadPermalink({ workspaceId, channelId: "C456", threadTs: null })).toBeNull()
  })

  it("returns null when the channel id is missing", () => {
    expect(threadPermalink({ workspaceId, channelId: "", threadTs: "1.2" })).toBeNull()
  })
})

describe("channelPermalink", () => {
  it("links to the channel when there is no thread", () => {
    expect(channelPermalink({ workspaceId: "T1", channelId: "C2" })).toBe("https://app.slack.com/client/T1/C2")
  })

  it("returns null without a workspace id", () => {
    expect(channelPermalink({ workspaceId: "", channelId: "C2" })).toBeNull()
  })
})

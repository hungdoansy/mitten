import { channelOfQueue, summarizeJob } from "@/services/admin/queues"
import { REACTIONS } from "@/constants"

describe("summarizeJob", () => {
  it("names an event post by its event, and keeps its channel and PR", () => {
    expect(
      summarizeJob("deliver_notice", {
        key: "github:d1:C1:7",
        channelId: "C1",
        notice: { kind: "event", event: { type: "reviewed" } },
        delivery: { prUrl: "https://github.com/a/b/pull/1" },
      })
    ).toEqual({ summary: 'Post "reviewed" to a thread', channelId: "C1", prUrl: "https://github.com/a/b/pull/1" })
  })

  it.each([
    [{ kind: "joined" }, "Announce someone joining a thread"],
    [{ kind: "tracked" }, 'Post "Now tracking" in a thread'],
    [{ kind: "untracked" }, "Confirm an untrack in a thread"],
    [{ kind: "reaction", action: "add", emoji: REACTIONS.MERGED }, `Add :${REACTIONS.MERGED}: on a root message`],
    [{ kind: "reaction", action: "remove", emoji: REACTIONS.CLOSED }, `Remove :${REACTIONS.CLOSED}: on a root message`],
  ])("names each other notice kind: %o", (notice, summary) => {
    expect(summarizeJob("deliver_notice", { channelId: "C1", notice })).toEqual({
      summary,
      channelId: "C1",
      prUrl: null,
    })
  })

  it("names a webhook by its host, and never surfaces the payload", () => {
    const summary = summarizeJob("process_webhook", { data: { provider: "gitlab", rawBody: "c2VjcmV0" } })
    expect(summary).toEqual({ summary: "Process a GitLab webhook", channelId: null, prUrl: null })
  })

  it("survives a payload missing the fields it reads", () => {
    expect(summarizeJob("deliver_notice", {}).summary).toBe("Post to a thread")
    expect(summarizeJob("process_webhook", {}).summary).toBe("Process a webhook")
    expect(summarizeJob("something_new", {}).summary).toBe("something_new")
  })
})

describe("channelOfQueue", () => {
  it("reads the channel out of a send queue's name only", () => {
    expect(channelOfQueue("slack-channel-C0123")).toBe("C0123")
    expect(channelOfQueue("webhook-processing")).toBeNull()
  })
})

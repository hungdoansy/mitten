import { channelOfQueue, summarizeJob } from "@/services/admin/queues"
import { REACTIONS } from "@/constants"
import { JOBS, QUEUES } from "@/constants/admin"
import { NOTICE_KIND, REACTION_ACTION } from "@/services/outbox/types"

describe("summarizeJob", () => {
  it("names an event post by its event, and keeps its channel and PR", () => {
    expect(
      summarizeJob(JOBS.DELIVER_NOTICE, {
        key: "github:d1:C1:7",
        channelId: "C1",
        notice: { kind: NOTICE_KIND.EVENT, event: { type: "reviewed" } },
        delivery: { prUrl: "https://github.com/a/b/pull/1" },
      })
    ).toEqual({ summary: 'Post "reviewed" to a thread', channelId: "C1", prUrl: "https://github.com/a/b/pull/1" })
  })

  it.each([
    [{ kind: NOTICE_KIND.JOINED }, "Announce someone joining a thread"],
    [{ kind: NOTICE_KIND.TRACKED }, 'Post "Now tracking" in a thread'],
    [{ kind: NOTICE_KIND.UNTRACKED }, "Confirm an untrack in a thread"],
    [
      { kind: NOTICE_KIND.REACTION, action: REACTION_ACTION.ADD, emoji: REACTIONS.MERGED },
      `Add :${REACTIONS.MERGED}: on a root message`,
    ],
    [
      { kind: NOTICE_KIND.REACTION, action: REACTION_ACTION.REMOVE, emoji: REACTIONS.CLOSED },
      `Remove :${REACTIONS.CLOSED}: on a root message`,
    ],
  ])("names each other notice kind: %o", (notice, summary) => {
    expect(summarizeJob(JOBS.DELIVER_NOTICE, { channelId: "C1", notice })).toEqual({
      summary,
      channelId: "C1",
      prUrl: null,
    })
  })

  it("names a webhook by its host, and never surfaces the payload", () => {
    const summary = summarizeJob(JOBS.PROCESS_WEBHOOK, { data: { provider: "gitlab", rawBody: "c2VjcmV0" } })
    expect(summary).toEqual({ summary: "Process a GitLab webhook", channelId: null, prUrl: null })
  })

  it("survives a payload missing the fields it reads", () => {
    expect(summarizeJob(JOBS.DELIVER_NOTICE, {}).summary).toBe("Post to a thread")
    expect(summarizeJob(JOBS.PROCESS_WEBHOOK, {}).summary).toBe("Process a webhook")
    expect(summarizeJob("something_new", {}).summary).toBe("something_new")
  })
})

describe("channelOfQueue", () => {
  it("reads the channel out of a send queue's name only", () => {
    expect(channelOfQueue("slack-channel-C0123")).toBe("C0123")
    expect(channelOfQueue(QUEUES.WEBHOOKS)).toBeNull()
  })
})

jest.mock("@/services/cache", () => ({
  cacheService: {
    getTrackedPRs: jest.fn(),
    countTrackedInThread: jest.fn(),
    joinThread: jest.fn(),
  },
}))
const mockResolveActor = jest.fn()
const mockResolveMentionedUsers = jest.fn(async () => new Map<string, string>())
jest.mock("@/services/mentions", () => ({
  resolveActor: (...args: unknown[]) => mockResolveActor(...args),
  resolveMentionedUsers: (...args: unknown[]) => mockResolveMentionedUsers(...(args as [])),
}))

import type { ParsedDelivery, PrEvent } from "@/providers/types"
import { cacheService } from "@/services/cache"
import { NOTICE_KIND, REACTION_ACTION, type OutboxJob } from "@/services/outbox/types"
import { processDelivery } from "@/services/queue/processors"
import { REACTIONS } from "@/constants"

const ref = {
  kind: "github" as const,
  host: "github.com",
  repoPath: "acme/api",
  number: 1,
  url: "https://github.com/acme/api/pull/1",
}
const actor = (username: string, id = "1") => ({ providerUserId: id, username })
const delivery = (...events: PrEvent[]): ParsedDelivery => ({ deliveryId: "d1", providerEventId: "1", events })

describe("processDelivery: the git stage queues neutral notices", () => {
  const getTrackedPRs = cacheService.getTrackedPRs as jest.Mock
  const countTrackedInThread = cacheService.countTrackedInThread as jest.Mock
  const joinThread = cacheService.joinThread as jest.Mock
  const enqueueNotice = jest.fn<Promise<void>, [OutboxJob, number?]>(async () => {})
  const deps = { enqueueNotice }

  const jobs = () => enqueueNotice.mock.calls.map(([job]) => job)
  const ofKind = (kind: OutboxJob["notice"]["kind"]) => jobs().filter((job) => job.notice.kind === kind)
  const eventNotice = (i = 0) => {
    const notice = ofKind(NOTICE_KIND.EVENT)[i]!.notice
    if (notice.kind !== NOTICE_KIND.EVENT) throw new Error("not an event")
    return notice
  }

  const tracked = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ id: i, channelId: `C${i}`, threadTs: `${i}.0`, messageTs: `${i}.1` }))

  const comment: PrEvent = { type: "commented", ref, actor: actor("octocat"), body: "hi", url: "https://c" }

  beforeEach(() => {
    enqueueNotice.mockClear()
    mockResolveActor.mockReset().mockResolvedValue({ mention: "<@U1>" })
    mockResolveMentionedUsers.mockReset().mockResolvedValue(new Map())
    getTrackedPRs.mockReset().mockResolvedValue(tracked(3))
    countTrackedInThread.mockReset().mockResolvedValue(1)
    joinThread.mockReset().mockResolvedValue(false)
  })

  it("posts the event as the adapter confirms it, and drops one it refutes", async () => {
    const confirmed = { ...comment, actor: actor("mallory", "66") }
    await processDelivery("gitlab", delivery(comment), { enqueueNotice, confirmEvent: async () => confirmed })
    expect(eventNotice().event).toEqual(confirmed)

    enqueueNotice.mockClear()
    await processDelivery("gitlab", delivery(comment), { enqueueNotice, confirmEvent: async () => null })
    expect(enqueueNotice).not.toHaveBeenCalled()
  })

  it("asks the adapter to confirm only events on a tracked PR", async () => {
    getTrackedPRs.mockResolvedValue([])
    const confirmEvent = jest.fn()
    await processDelivery("gitlab", delivery(comment), { enqueueNotice, confirmEvent })
    expect(confirmEvent).not.toHaveBeenCalled()
  })

  it("queues no Slack layout: the event itself travels, for the outbox to render", async () => {
    await processDelivery("github", delivery(comment), deps)
    expect(eventNotice()).toEqual({
      kind: NOTICE_KIND.EVENT,
      event: comment,
      mentions: { actor: "<@U1>" },
      sharedThread: false,
    })
  })

  describe("tagging the people a comment mentions", () => {
    it("looks up the usernames the adapter found and carries the linked ones as JSON-safe pairs", async () => {
      mockResolveMentionedUsers.mockResolvedValue(new Map([["alice", "<@UALICE>"]]))
      const mentioning: PrEvent = { ...comment, body: "@Alice and @bob, thoughts?", mentioned: ["Alice", "bob"] }

      await processDelivery("github", delivery(mentioning), deps)

      expect(mockResolveMentionedUsers).toHaveBeenCalledWith("github", "github.com", ["Alice", "bob"])
      expect(eventNotice().mentions.inBody).toEqual([["alice", "<@UALICE>"]])
      // Survives the JSON round trip Bull puts job data through.
      expect(JSON.parse(JSON.stringify(eventNotice())).mentions.inBody).toEqual([["alice", "<@UALICE>"]])
    })
  })

  it("marks only the thread that tracks several PRs as shared", async () => {
    countTrackedInThread.mockImplementation(async (channelId: string) => (channelId === "C1" ? 2 : 1))
    await processDelivery("github", delivery(comment), deps)

    expect(countTrackedInThread).toHaveBeenCalledWith("C1", "1.1")
    expect([0, 1, 2].map((i) => eventNotice(i).sharedThread)).toEqual([false, true, false])
  })

  it("carries a linked actor's sender, so the post goes out under their name", async () => {
    const sender = { username: "alice", iconUrl: "https://img/a.png" }
    mockResolveActor.mockResolvedValue({ mention: "<@U1>", sender })
    await processDelivery("github", delivery(comment), deps)
    expect(eventNotice().mentions.sender).toEqual(sender)
  })

  it("resolves the actor's mention once for a PR tracked in three channels", async () => {
    await processDelivery("github", delivery(comment), deps)

    expect(mockResolveActor).toHaveBeenCalledTimes(1)
    expect(mockResolveActor).toHaveBeenCalledWith("github", "github.com", "1", "octocat")
    expect(ofKind(NOTICE_KIND.EVENT)).toHaveLength(3)
  })

  it("looks the PR up by identity", async () => {
    await processDelivery("github", delivery(comment), deps)
    expect(getTrackedPRs).toHaveBeenCalledWith(ref)
  })

  it("does nothing for a delivery with no events", async () => {
    await processDelivery("github", delivery(), deps)
    expect(getTrackedPRs).not.toHaveBeenCalled()
    expect(enqueueNotice).not.toHaveBeenCalled()
  })

  it("does not resolve mentions for a PR nobody tracks", async () => {
    getTrackedPRs.mockResolvedValue([])
    await processDelivery("github", delivery(comment), deps)
    expect(mockResolveActor).not.toHaveBeenCalled()
    expect(enqueueNotice).not.toHaveBeenCalled()
  })

  it("gives each tracking its own provider-scoped key, thread and delivery record", async () => {
    await processDelivery("github", delivery(comment), deps)

    expect(ofKind(NOTICE_KIND.EVENT).map((job) => [job.key, job.channelId, job.threadTs])).toEqual([
      ["github:d1:C0:0", "C0", "0.0"],
      ["github:d1:C1:1", "C1", "1.0"],
      ["github:d1:C2:2", "C2", "2.0"],
    ])
    expect(ofKind(NOTICE_KIND.EVENT)[1]!.delivery).toEqual({
      provider: "github",
      deliveryId: "d1",
      providerEventId: "1",
      trackingId: 1,
      prUrl: ref.url,
    })
  })

  it("queues a merge's badge after its post in every channel, keyed apart from the post", async () => {
    await processDelivery("github", delivery({ type: "merged", ref, actor: actor("bob", "3") }), deps)

    expect(jobs().map((job) => [job.channelId, job.notice.kind])).toEqual([
      ["C0", NOTICE_KIND.EVENT],
      ["C0", NOTICE_KIND.REACTION],
      ["C1", NOTICE_KIND.EVENT],
      ["C1", NOTICE_KIND.REACTION],
      ["C2", NOTICE_KIND.EVENT],
      ["C2", NOTICE_KIND.REACTION],
    ])
    expect(ofKind(NOTICE_KIND.REACTION).map((job) => job.key)).toEqual([
      "github:d1:C0:0:reaction",
      "github:d1:C1:1:reaction",
      "github:d1:C2:2:reaction",
    ])
    expect(ofKind(NOTICE_KIND.REACTION)[0]!.notice).toEqual({
      kind: NOTICE_KIND.REACTION,
      action: REACTION_ACTION.ADD,
      emoji: REACTIONS.MERGED,
      messageTs: "0.1",
    })
  })

  it("delays a close's post and its x badge by 3 s in every channel", async () => {
    await processDelivery("github", delivery({ type: "closed", ref, actor: actor("carol") }), deps)

    expect(enqueueNotice.mock.calls.map(([, delay]) => delay)).toEqual([3000, 3000, 3000, 3000, 3000, 3000])
    expect(ofKind(NOTICE_KIND.REACTION).map((job) => job.notice)).toEqual(
      Array(3).fill(expect.objectContaining({ action: REACTION_ACTION.ADD, emoji: REACTIONS.CLOSED }))
    )
  })

  it("takes the x badge off in every channel when a PR is reopened", async () => {
    await processDelivery("github", delivery({ type: "reopened", ref, actor: actor("carol") }), deps)
    expect(ofKind(NOTICE_KIND.REACTION).map((job) => job.notice)).toEqual(
      Array(3).fill(expect.objectContaining({ action: REACTION_ACTION.REMOVE, emoji: REACTIONS.CLOSED }))
    )
  })

  it("queues no badge for a comment, a review or a push, and no delay", async () => {
    await processDelivery("github", delivery(comment), deps)
    await processDelivery("github", delivery({ type: "pushed", ref, actor: actor("grace"), headSha: "abc" }), deps)
    expect(ofKind(NOTICE_KIND.REACTION)).toEqual([])
    expect(new Set(enqueueNotice.mock.calls.map(([, delay]) => delay))).toEqual(new Set([0]))
  })

  it("queues no badge for a tracking with no root message", async () => {
    getTrackedPRs.mockResolvedValue([{ id: 0, channelId: "C0", threadTs: "0.0" }])
    await processDelivery("github", delivery({ type: "merged", ref, actor: actor("bob") }), deps)
    expect(ofKind(NOTICE_KIND.REACTION)).toEqual([])
  })

  describe("announcing a first post in a thread", () => {
    it("queues the join notice just before the post, only where the actor is new", async () => {
      joinThread.mockImplementation(async (channelId: string) => channelId === "C1")
      await processDelivery("github", delivery(comment), deps)

      expect(joinThread).toHaveBeenCalledWith("C0", "0.1", "github:github.com:1")
      expect(jobs().map((job) => [job.channelId, job.notice.kind])).toEqual([
        ["C0", NOTICE_KIND.EVENT],
        ["C1", NOTICE_KIND.JOINED],
        ["C1", NOTICE_KIND.EVENT],
        ["C2", NOTICE_KIND.EVENT],
      ])
      expect(ofKind(NOTICE_KIND.JOINED)[0]).toEqual(
        expect.objectContaining({
          key: "github:d1:C1:1:joined",
          threadTs: "1.0",
          notice: { kind: NOTICE_KIND.JOINED, mention: "<@U1>" },
        })
      )
    })

    it("never announces whoever asked for the review", async () => {
      joinThread.mockResolvedValue(true)
      mockResolveActor.mockResolvedValue({ mention: "<@U1>", slackUserId: "U1" })
      getTrackedPRs.mockResolvedValue([
        { id: 0, channelId: "C0", threadTs: "0.0", messageTs: "0.1", createdByUserId: "U1" },
      ])
      await processDelivery("github", delivery(comment), deps)

      expect(joinThread).not.toHaveBeenCalled()
      expect(ofKind(NOTICE_KIND.JOINED)).toEqual([])
    })

    it("never announces a bot", async () => {
      joinThread.mockResolvedValue(true)
      const botMerge: PrEvent = { type: "merged", ref, actor: { ...actor("renovate[bot]"), bot: true } }
      await processDelivery("github", delivery(botMerge), deps)

      expect(joinThread).not.toHaveBeenCalled()
      expect(ofKind(NOTICE_KIND.JOINED)).toEqual([])
    })
  })
})

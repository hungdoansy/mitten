jest.mock("@/services/cache", () => ({
  cacheService: {
    isDelivered: jest.fn(),
    acquireDeliveryLock: jest.fn(),
    markDelivered: jest.fn(),
    releaseDeliveryLock: jest.fn(),
    setDeliveryStatus: jest.fn(),
  },
}))
jest.mock("@/services/rate-limiter", () => ({
  rateLimiterService: { checkChannelRateLimit: jest.fn(), waitForRateLimit: jest.fn() },
}))
const mockSender = {
  post: jest.fn(),
  delete: jest.fn(),
  addReaction: jest.fn(),
  removeReaction: jest.fn(),
}
jest.mock("@/services/slack/sender", () => ({ slackSender: mockSender }))
const mockStopTrackingsInGoneThread = jest.fn()
jest.mock("@/services/trackings", () => ({
  stopTrackingsInGoneThread: (...args: unknown[]) => mockStopTrackingsInGoneThread(...args),
}))
const mockRecordDelivery = jest.fn()
jest.mock("@/services/deliveries", () => ({
  ...jest.requireActual("@/services/deliveries"),
  recordDelivery: (...args: unknown[]) => mockRecordDelivery(...args),
}))
const mockIsPaused = jest.fn()
jest.mock("@/services/pause", () => ({ pauseService: { isPaused: () => mockIsPaused() } }))
const mockIsChannelOn = jest.fn()
jest.mock("@/services/channels", () => ({
  isChannelOn: (...args: unknown[]) => mockIsChannelOn(...args),
  touchChannel: jest.fn(),
}))
jest.mock("@/utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

import type { PrEvent } from "@/providers/types"
import { cacheService } from "@/services/cache"
import { NOTICE_KIND, REACTION_ACTION, type Notice, type OutboxJob, type ReactionAction } from "@/services/outbox/types"
import { deliverNotice } from "@/services/outbox/worker"
import { rateLimiterService } from "@/services/rate-limiter"
import { REACTIONS, type ReactionName, EVENT_EMOJI } from "@/constants"

const isDelivered = cacheService.isDelivered as jest.Mock
const acquireLock = cacheService.acquireDeliveryLock as jest.Mock
const markDelivered = cacheService.markDelivered as jest.Mock
const releaseLock = cacheService.releaseDeliveryLock as jest.Mock
const setStatus = cacheService.setDeliveryStatus as jest.Mock
const checkRate = rateLimiterService.checkChannelRateLimit as jest.Mock
const waitRate = rateLimiterService.waitForRateLimit as jest.Mock
const post = mockSender.post

const ref = {
  kind: "github" as const,
  host: "github.com",
  repoPath: "acme/api",
  number: 1,
  url: "https://github.com/acme/api/pull/1",
}
const comment: PrEvent = {
  type: "commented",
  ref,
  actor: { providerUserId: "1", username: "alice" },
  body: "hello",
  url: "https://c",
}

const eventJob = (over: Partial<OutboxJob> = {}): OutboxJob => ({
  key: "github:d1:C1:7",
  channelId: "C1",
  threadTs: "5.5",
  notice: { kind: NOTICE_KIND.EVENT, event: comment, mentions: { actor: "<@U1>" }, sharedThread: false },
  delivery: { provider: "github", deliveryId: "d1", providerEventId: "42", trackingId: 7, prUrl: ref.url },
  ...over,
})
const job = (notice: Notice, key = "k1"): OutboxJob => ({ key, channelId: "C1", threadTs: "5.5", notice })
const slackError = (code: string) =>
  Object.assign(new Error(`An API error occurred: ${code}`), { data: { ok: false, error: code } })

beforeEach(() => {
  jest.clearAllMocks()
  mockIsPaused.mockResolvedValue(false)
  mockIsChannelOn.mockReset().mockResolvedValue(true)
  isDelivered.mockResolvedValue(false)
  acquireLock.mockResolvedValue("tok")
  checkRate.mockResolvedValue(true)
  post.mockReset().mockResolvedValue({ ts: "111.222", message: { thread_ts: "5.5" } })
  mockSender.addReaction.mockReset().mockResolvedValue(undefined)
  mockSender.removeReaction.mockReset().mockResolvedValue(undefined)
})

describe("deliverNotice: rendering each kind at send time", () => {
  it("renders a git event into the thread, as the actor when they are linked", async () => {
    const linked = eventJob()
    if (linked.notice.kind === NOTICE_KIND.EVENT)
      linked.notice.mentions.sender = { username: "alice", iconUrl: "https://img/a.png" }
    await deliverNotice(linked)
    expect(post).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: "C1",
        thread_ts: "5.5",
        unfurl_links: false,
        username: "alice",
        icon_url: "https://img/a.png",
      })
    )
    expect(JSON.stringify(post.mock.calls[0][0].attachments)).toContain("hello")
  })

  it("posts as mitten when the event has no sender", async () => {
    await deliverNotice(eventJob())
    expect(post.mock.calls[0][0]).not.toHaveProperty("username")
    expect(post.mock.calls[0][0]).not.toHaveProperty("icon_url")
  })

  it.each<[string, Notice, string]>([
    ["a join", { kind: NOTICE_KIND.JOINED, mention: "<@U3>" }, `${EVENT_EMOJI.JOINED} <@U3> joined the thread`],
    ["a tracking ack", { kind: NOTICE_KIND.TRACKED, lines: [{ ref, title: "Fix login" }] }, "Now tracking"],
    [
      "an untrack confirmation",
      {
        kind: NOTICE_KIND.UNTRACKED,
        prs: [{ kind: "github", url: ref.url, repoPath: "acme/api", number: 1 }],
        actor: { slackUserId: "U9", source: "console" },
      },
      "Stopped tracking PR",
    ],
  ])("posts %s in the thread as mitten", async (_label, notice, text) => {
    await deliverNotice(job(notice))
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ channel: "C1", thread_ts: "5.5", text }))
    expect(post.mock.calls[0][0]).not.toHaveProperty("username")
    expect(markDelivered).toHaveBeenCalledWith("k1")
  })

  it("records a timeline row and delivery status for a git event only", async () => {
    await deliverNotice(job({ kind: NOTICE_KIND.JOINED, mention: "<@U3>" }))
    expect(mockRecordDelivery).not.toHaveBeenCalled()
    expect(setStatus).not.toHaveBeenCalled()

    await deliverNotice(eventJob())
    expect(mockRecordDelivery).toHaveBeenCalledWith(
      expect.objectContaining({
        trackingId: 7,
        deliveryId: "d1",
        eventType: "commented",
        outcome: { status: "DELIVERED", slackMessageTs: "111.222" },
      })
    )
    expect(setStatus).toHaveBeenCalledWith("d1", expect.objectContaining({ status: "DELIVERED" }))
  })
})

describe("deliverNotice: pause", () => {
  it("drops every kind while paused, without posting or marking", async () => {
    mockIsPaused.mockResolvedValue(true)
    await deliverNotice(eventJob())
    await deliverNotice(job({ kind: NOTICE_KIND.UNTRACKED, prs: [], actor: { slackUserId: "U9", source: "console" } }))
    await deliverNotice(
      job({ kind: NOTICE_KIND.REACTION, action: REACTION_ACTION.ADD, messageTs: "1.1", emoji: REACTIONS.CLOSED })
    )
    expect(post).not.toHaveBeenCalled()
    expect(mockSender.addReaction).not.toHaveBeenCalled()
    expect(markDelivered).not.toHaveBeenCalled()
  })
})

describe("deliverNotice: a channel mitten is off in", () => {
  it("drops every kind, without posting or marking, so turning it back on replays nothing", async () => {
    mockIsChannelOn.mockResolvedValue(false)
    await deliverNotice(eventJob())
    await deliverNotice(
      job({ kind: NOTICE_KIND.REACTION, action: REACTION_ACTION.ADD, messageTs: "1.1", emoji: REACTIONS.CLOSED })
    )
    expect(mockIsChannelOn).toHaveBeenCalledWith("C1")
    expect(post).not.toHaveBeenCalled()
    expect(mockSender.addReaction).not.toHaveBeenCalled()
    expect(markDelivered).not.toHaveBeenCalled()
  })
})

describe("deliverNotice: idempotency", () => {
  it("skips a notice already delivered (retry de-dupe), before taking the lock", async () => {
    isDelivered.mockResolvedValue(true)
    await deliverNotice(eventJob())
    expect(isDelivered).toHaveBeenCalledWith("github:d1:C1:7")
    expect(post).not.toHaveBeenCalled()
    expect(acquireLock).not.toHaveBeenCalled()
  })

  it("posts, marks delivered, and releases the lock with its token", async () => {
    await deliverNotice(eventJob())
    expect(post).toHaveBeenCalledTimes(1)
    expect(markDelivered).toHaveBeenCalledWith("github:d1:C1:7")
    expect(releaseLock).toHaveBeenCalledWith("github:d1:C1:7", "tok")
  })

  it("marks delivered only after Slack accepts the post", async () => {
    let postedBeforeMark = false
    markDelivered.mockImplementation(async () => {
      postedBeforeMark = post.mock.calls.length > 0
    })
    await deliverNotice(eventJob())
    expect(postedBeforeMark).toBe(true)
  })

  it("does not mark delivered on a failure, records it, releases the lock and rethrows for Bull", async () => {
    post.mockRejectedValue(new Error("channel_not_found"))
    await expect(deliverNotice(eventJob())).rejects.toThrow("channel_not_found")
    expect(markDelivered).not.toHaveBeenCalled()
    expect(mockRecordDelivery).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: { status: "FAILED", errorMessage: "channel_not_found" } })
    )
    expect(releaseLock).toHaveBeenCalledWith("github:d1:C1:7", "tok")
  })

  it("re-checks the mark after taking the lock, so a run that lost the race does not post again", async () => {
    isDelivered.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    await deliverNotice(eventJob())
    expect(isDelivered).toHaveBeenCalledTimes(2)
    expect(post).not.toHaveBeenCalled()
    expect(releaseLock).toHaveBeenCalledWith("github:d1:C1:7", "tok")
  })

  it("skips without throwing when another worker holds the lock", async () => {
    acquireLock.mockResolvedValue(null)
    await expect(deliverNotice(eventJob())).resolves.toBeUndefined()
    expect(post).not.toHaveBeenCalled()
    expect(releaseLock).not.toHaveBeenCalled()
  })
})

describe("deliverNotice: a deleted thread", () => {
  it("takes back a post that landed outside its thread and stops that thread's trackings", async () => {
    post.mockResolvedValue({ ts: "111.222", message: {} })
    await deliverNotice(eventJob())

    expect(mockSender.delete).toHaveBeenCalledWith("C1", "111.222")
    expect(mockStopTrackingsInGoneThread).toHaveBeenCalledWith("C1", "5.5")
    expect(markDelivered).toHaveBeenCalledWith("github:d1:C1:7")
    expect(mockRecordDelivery).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: expect.objectContaining({ status: "FAILED" }) })
    )
    expect(setStatus).not.toHaveBeenCalledWith("d1", expect.objectContaining({ status: "DELIVERED" }))
  })

  it("does the same for a tracking ack, the case the tracking handler used to check itself", async () => {
    post.mockResolvedValue({ ts: "111.222", message: {} })
    await deliverNotice(job({ kind: NOTICE_KIND.TRACKED, lines: [{ ref, title: null }] }))
    expect(mockSender.delete).toHaveBeenCalledWith("C1", "111.222")
    expect(mockStopTrackingsInGoneThread).toHaveBeenCalledWith("C1", "5.5")
  })

  it("still stops the trackings when the stray post cannot be deleted", async () => {
    post.mockResolvedValue({ ts: "111.222", message: {} })
    mockSender.delete.mockRejectedValue(new Error("cant_delete_message"))
    await deliverNotice(eventJob())
    expect(mockStopTrackingsInGoneThread).toHaveBeenCalledWith("C1", "5.5")
  })
})

describe("deliverNotice: the channel's rate limit is slept, not just measured", () => {
  it("posts without waiting when the slot is free", async () => {
    await deliverNotice(eventJob())
    expect(checkRate).toHaveBeenCalledWith("C1")
    expect(waitRate).not.toHaveBeenCalled()
  })

  it("sleeps for the backoff, then re-acquires the slot before posting", async () => {
    jest.useFakeTimers()
    try {
      checkRate.mockResolvedValueOnce(false).mockResolvedValue(true)
      waitRate.mockResolvedValue(1000)
      const promise = deliverNotice(eventJob())
      await jest.advanceTimersByTimeAsync(0)
      expect(post).not.toHaveBeenCalled()
      await jest.advanceTimersByTimeAsync(1000)
      await promise
      expect(checkRate).toHaveBeenCalledTimes(2)
      expect(post).toHaveBeenCalledTimes(1)
    } finally {
      jest.useRealTimers()
    }
  })

  it("still sleeps when the slot is refused but the wait reads 0", async () => {
    jest.useFakeTimers()
    try {
      checkRate.mockResolvedValueOnce(false).mockResolvedValue(true)
      waitRate.mockResolvedValue(0)
      const promise = deliverNotice(eventJob())
      await jest.advanceTimersByTimeAsync(0)
      expect(checkRate).toHaveBeenCalledTimes(1)
      await jest.advanceTimersByTimeAsync(50)
      await promise
      expect(post).toHaveBeenCalledTimes(1)
    } finally {
      jest.useRealTimers()
    }
  })

  it("waits for the slot before a badge too", async () => {
    jest.useFakeTimers()
    try {
      checkRate.mockResolvedValueOnce(false).mockResolvedValue(true)
      waitRate.mockResolvedValue(2000)
      const promise = deliverNotice(
        job({ kind: NOTICE_KIND.REACTION, action: REACTION_ACTION.ADD, messageTs: "1.1", emoji: REACTIONS.MERGED })
      )
      await jest.advanceTimersByTimeAsync(0)
      expect(mockSender.addReaction).not.toHaveBeenCalled()
      await jest.advanceTimersByTimeAsync(2000)
      await promise
      expect(mockSender.addReaction).toHaveBeenCalledWith("C1", "1.1", REACTIONS.MERGED)
    } finally {
      jest.useRealTimers()
    }
  })
})

describe("deliverNotice: the root message's badge", () => {
  const badge = (action: ReactionAction, emoji: ReactionName = REACTIONS.MERGED) =>
    job({ kind: NOTICE_KIND.REACTION, action, messageTs: "1.1", emoji })

  it("adds or removes the emoji on the root message, with no post", async () => {
    await deliverNotice(badge(REACTION_ACTION.ADD))
    await deliverNotice(badge(REACTION_ACTION.REMOVE, REACTIONS.CLOSED))
    expect(mockSender.addReaction).toHaveBeenCalledWith("C1", "1.1", REACTIONS.MERGED)
    expect(mockSender.removeReaction).toHaveBeenCalledWith("C1", "1.1", REACTIONS.CLOSED)
    expect(post).not.toHaveBeenCalled()
  })

  it.each(["invalid_name", "already_reacted", "no_reaction"])(
    "counts Slack's %s as done, so the job is not retried",
    async (code) => {
      mockSender.addReaction.mockRejectedValue(slackError(code))
      await expect(deliverNotice(badge(REACTION_ACTION.ADD))).resolves.toBeUndefined()
    }
  )

  it("still fails on any other Slack error", async () => {
    mockSender.addReaction.mockRejectedValue(slackError("channel_not_found"))
    await expect(deliverNotice(badge(REACTION_ACTION.ADD))).rejects.toThrow("channel_not_found")
  })
})

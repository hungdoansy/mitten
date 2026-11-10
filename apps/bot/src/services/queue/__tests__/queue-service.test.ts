// A stand-in for Bull: each queue records its processors and the jobs added to it.
const mockQueues = new Map<string, MockQueue>()
class MockQueue {
  processors = new Map<string, (job: { data: unknown }) => Promise<void>>()
  added: { name: string; data: unknown; opts: { delay?: number; jobId?: string } }[] = []
  waiting = 0
  delayed = 0
  constructor(public name: string) {
    mockQueues.set(name, this)
  }
  process(name: string, _concurrency: number, fn: (job: { data: unknown }) => Promise<void>) {
    this.processors.set(name, fn)
  }
  async add(name: string, data: unknown, opts: { delay?: number; jobId?: string }) {
    this.added.push({ name, data, opts })
  }
  getWaitingCount = async () => this.waiting
  getDelayedCount = async () => this.delayed
  on() {}
  close = async () => {}
}
jest.mock("bull", () => ({ __esModule: true, default: MockQueue }))
const mockDeliverNotice = jest.fn()
jest.mock("@/services/outbox/worker", () => ({ deliverNotice: (...args: unknown[]) => mockDeliverNotice(...args) }))
jest.mock("@/services/redis", () => ({ redisService: { scanKeys: jest.fn(async () => []) } }))
jest.mock("@/utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

import { config } from "@/config"
import { NOTICE_KIND, type OutboxJob } from "@/services/outbox/types"
import { queueService } from "@/services/queue"
import { JOBS } from "@/constants/admin"

const job = (over: Partial<OutboxJob> = {}): OutboxJob => ({
  key: "untracked:C1:1.1:abc:5",
  channelId: "C1",
  threadTs: "1.1",
  notice: { kind: NOTICE_KIND.JOINED, mention: "<@U1>" },
  ...over,
})

beforeEach(() => {
  mockDeliverNotice.mockReset()
  for (const queue of mockQueues.values()) {
    queue.added = []
    queue.waiting = 0
    queue.delayed = 0
  }
})

describe("queueService.enqueueNotice", () => {
  it("puts the notice in its channel's outbox under its key, so the same notice queued twice is one job", async () => {
    await queueService.enqueueNotice(job())
    const outbox = mockQueues.get("slack-channel-C1")!
    expect(outbox.added).toEqual([{ name: JOBS.DELIVER_NOTICE, data: job(), opts: { delay: 0, jobId: job().key } }])
  })

  it("spaces a notice behind everything already waiting or delayed in that channel, plus any extra delay", async () => {
    await queueService.enqueueNotice(job())
    const outbox = mockQueues.get("slack-channel-C1")!
    outbox.waiting = 2
    outbox.delayed = 1
    await queueService.enqueueNotice(job({ key: "k2" }), 3000)
    expect(outbox.added[1]!.opts.delay).toBe(3 * config.rateLimit.channelDelay + 3000)
  })

  it("gives each channel its own outbox", async () => {
    await queueService.enqueueNotice(job({ channelId: "C2" }))
    expect(mockQueues.get("slack-channel-C2")!.added).toHaveLength(1)
    expect(mockQueues.get("slack-channel-C1")?.added ?? []).toHaveLength(0)
  })
})

describe("a channel outbox's processors", () => {
  it("hands each notice to the outbox worker", async () => {
    await queueService.enqueueNotice(job())
    await mockQueues.get("slack-channel-C1")!.processors.get(JOBS.DELIVER_NOTICE)!({ data: job() })
    expect(mockDeliverNotice).toHaveBeenCalledWith(job())
  })

  it("drops a job left in the old send_message shape instead of failing it", async () => {
    await queueService.enqueueNotice(job())
    const retired = mockQueues.get("slack-channel-C1")!.processors.get("send_message")
    await expect(retired!({ data: { type: "commented", data: {} } })).resolves.toBeUndefined()
    expect(mockDeliverNotice).not.toHaveBeenCalled()
  })

  it("runs no reactions queue any more", () => {
    expect(mockQueues.has("reactions")).toBe(false)
    expect(queueService.queueByName("reactions")).toBeNull()
  })
})

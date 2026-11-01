import { EventEmitter } from "node:events"

import type Queue from "bull"

import { logger } from "@/utils/logger"

import { registerQueueEvents } from "@/services/queue/queue-events"

jest.mock("@/utils/logger", () => ({ logger: { error: jest.fn(), warn: jest.fn() } }))

const logged = { error: logger.error as unknown as jest.Mock, warn: logger.warn as unknown as jest.Mock }

/** Bull queues are EventEmitters underneath, so a bare emitter exercises the same listeners. */
function watched(name: string): EventEmitter {
  const emitter = new EventEmitter()
  registerQueueEvents(emitter as unknown as Queue.Queue, name)
  return emitter
}

beforeEach(() => {
  logged.error.mockClear()
  logged.warn.mockClear()
})

describe("registerQueueEvents", () => {
  it("keeps a queue error from throwing out of the emitter", () => {
    const fault = new Error("ECONNRESET")
    expect(() => watched("cleanup").emit("error", fault)).not.toThrow()
    expect(logged.error).toHaveBeenCalledWith(expect.any(String), { error: fault, queue: "cleanup" })
  })

  it("is what stops the throw: a bare emitter rethrows an unheard error", () => {
    expect(() => new EventEmitter().emit("error", new Error("unheard"))).toThrow("unheard")
  })

  it("logs a failed job with the error itself and where it stood", () => {
    const fault = new Error("render failed")
    watched("slack-channel-C1").emit("failed", { id: "7", name: "deliver_notice", attemptsMade: 3 }, fault)
    expect(logged.error).toHaveBeenCalledWith(expect.any(String), {
      error: fault,
      queue: "slack-channel-C1",
      jobId: "7",
      jobName: "deliver_notice",
      attemptsMade: 3,
    })
  })

  it("reports a stalled job as a warning, not an error", () => {
    watched("webhook-processing").emit("stalled", { id: "9", name: "process_webhook" })
    expect(logged.warn).toHaveBeenCalledWith(expect.any(String), {
      queue: "webhook-processing",
      jobId: "9",
      jobName: "process_webhook",
    })
    expect(logged.error).not.toHaveBeenCalled()
  })

  it.each(["failed", "stalled"])("copes with %s arriving without a job", (event) => {
    const queue = watched("cleanup")
    expect(() => queue.emit(event, undefined, new Error("gone"))).not.toThrow()
    const calls = [...logged.error.mock.calls, ...logged.warn.mock.calls]
    expect(calls).toHaveLength(1)
    expect(calls[0]![1]).toMatchObject({ queue: "cleanup", jobId: undefined, jobName: undefined })
  })
})

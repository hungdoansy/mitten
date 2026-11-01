import type Queue from "bull"

import { logger } from "@/utils/logger"

/**
 * Turns a queue's trouble into log lines. Bull re-emits Redis faults as `error`, and an emitter
 * nobody listens to for `error` throws it, which would take the process down; with a listener,
 * Bull's own retries get the chance to recover.
 */
export function registerQueueEvents<T>(queue: Queue.Queue<T>, name: string): void {
  const jobContext = (job: Queue.Job<T> | undefined) => ({ queue: name, jobId: job?.id, jobName: job?.name })

  queue.on("error", (error) => logger.error("Queue reported an error", { error, queue: name }))
  queue.on("failed", (job, error) =>
    logger.error("Queue job failed", { error, ...jobContext(job), attemptsMade: job?.attemptsMade })
  )
  queue.on("stalled", (job) => logger.warn("Queue job stalled", { ...jobContext(job) }))
}

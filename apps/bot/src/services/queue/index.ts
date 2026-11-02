import { createHash } from "node:crypto"

import Queue from "bull"
import { config } from "@/config"
import { CHANNEL_QUEUE_PREFIX } from "@/constants/admin"
import { adapterFor } from "@/providers/registry"
import type { ProviderKind, RawRequest } from "@/providers/types"
import { pauseService } from "@/services/pause"
import { redisService } from "@/services/redis"
import { logger } from "@/utils/logger"

import type { OutboxJob } from "@/services/outbox/types"
import { deliverNotice } from "@/services/outbox/worker"
import { processDelivery, runCleanup } from "@/services/queue/processors"
import { registerQueueEvents } from "@/services/queue/queue-events"
import type { WebhookProcessingJob } from "@/services/queue/types"

export type { WebhookProcessingJob }

/** Job names a channel queue held before the outbox; one left over from an older deploy is dropped. */
const RETIRED_CHANNEL_JOBS = ["send_message"] as const

/**
 * The Bull lists that exist only while they hold jobs. Matching on the bare queue prefix would also
 * hit the `:meta` and `:id` keys every channel ever seen leaves behind, and opening a queue for each
 * of those would pile up Redis connections for channels with nothing to send.
 */
const BACKLOG_STATES = ["wait", "delayed", "active"] as const
const CHANNEL_IN_BULL_KEY = new RegExp(`^bull:${CHANNEL_QUEUE_PREFIX}([^:]+):`)

const DAILY_AT_2AM = "0 2 * * *"

type JobCounts = { waiting: number; active: number; completed: number; failed: number } | { error: string }

/** Attempts and exponential backoff from config, for queues whose jobs are worth retrying. */
function retried(): Queue.JobOptions {
  return { attempts: config.queue.retryAttempts, backoff: { type: "exponential", delay: config.queue.retryDelay } }
}

function openQueue<T>(name: string, defaultJobOptions: Queue.JobOptions): Queue.Queue<T> {
  const queue = new Queue<T>(name, config.redis.url, { defaultJobOptions })
  registerQueueEvents(queue, name)
  return queue
}

async function countJobs(label: string, queue: Queue.Queue): Promise<JobCounts> {
  try {
    const [waiting, active, completed, failed] = await Promise.all([
      queue.getWaitingCount(),
      queue.getActiveCount(),
      queue.getCompletedCount(),
      queue.getFailedCount(),
    ])
    return { waiting, active, completed, failed }
  } catch (error) {
    logger.error("Could not count a queue's jobs", { error, queueName: label })
    return { error: error instanceof Error ? error.message : "Unknown error" }
  }
}

export class QueueService {
  private static instance: QueueService
  private readonly webhookQueue: Queue.Queue<WebhookProcessingJob>
  private readonly cleanupQueue: Queue.Queue
  private readonly channelQueues = new Map<string, Queue.Queue<OutboxJob>>()

  private constructor() {
    this.webhookQueue = openQueue("webhook-processing", { ...retried(), removeOnComplete: 100, removeOnFail: 50 })
    this.cleanupQueue = openQueue("cleanup", { attempts: 1, removeOnComplete: 10, removeOnFail: 5 })

    this.webhookQueue.process("process_webhook", config.queue.concurrency, (job) => this.handleWebhook(job.data))
    this.cleanupQueue.process("cleanup", 1, async () => {
      // A failure propagates to Bull, whose `failed` listener logs it.
      await runCleanup([this.webhookQueue, ...this.channelQueues.values()])
      logger.info("Cleanup finished")
    })
  }

  public static getInstance(): QueueService {
    QueueService.instance ??= new QueueService()
    return QueueService.instance
  }

  /**
   * A channel's outbox: every post and badge mitten puts in that channel, one at a time, so they
   * keep their order and the channel's pacing. Created on first use.
   */
  private getChannelQueue(channelId: string): Queue.Queue<OutboxJob> {
    const existing = this.channelQueues.get(channelId)
    if (existing) return existing

    const outbox = openQueue<OutboxJob>(`${CHANNEL_QUEUE_PREFIX}${channelId}`, {
      ...retried(),
      removeOnComplete: 50,
      removeOnFail: 25,
    })
    outbox.process("deliver_notice", 1, async (job) => deliverNotice(job.data))
    for (const retired of RETIRED_CHANNEL_JOBS) {
      outbox.process(retired, 1, async () => {
        logger.warn("Dropped a job queued in a format this version no longer sends", { channelId, jobName: retired })
      })
    }
    this.channelQueues.set(channelId, outbox)
    return outbox
  }

  /**
   * Opens, at boot, every channel outbox a restart left holding jobs. Outboxes otherwise open only
   * when their channel gets a new notice, and until then nothing would drain the backlog.
   */
  public async registerKnownChannelProcessors(): Promise<void> {
    try {
      const keys = await Promise.all(
        BACKLOG_STATES.map((state) => redisService.scanKeys(`bull:${CHANNEL_QUEUE_PREFIX}*:${state}`))
      )
      const channelIds = new Set(keys.flat().flatMap((key) => CHANNEL_IN_BULL_KEY.exec(key)?.[1] ?? []))
      for (const channelId of channelIds) this.getChannelQueue(channelId)
      logger.info("Reopened channel outboxes with pending jobs", { channelCount: channelIds.size })
    } catch (error) {
      logger.error("Could not reopen channel outboxes at boot", { error })
    }
  }

  /** How far behind the channel's pending notices a new one has to wait. */
  private async backlogDelay(channelId: string): Promise<number> {
    try {
      const outbox = this.getChannelQueue(channelId)
      // Delayed jobs are the spacing already handed out; counting only waiting ones would let a
      // new notice in at nearly no delay whenever the backlog is spread over time.
      const [waiting, delayed] = await Promise.all([outbox.getWaitingCount(), outbox.getDelayedCount()])
      return (waiting + delayed) * config.rateLimit.channelDelay
    } catch (error) {
      logger.error("Could not size a channel's backlog, queueing without spacing", { error, channelId })
      return 0
    }
  }

  private async handleWebhook({ data: { provider, headers, rawBody } }: WebhookProcessingJob): Promise<void> {
    if (await pauseService.isPaused()) {
      logger.info("Dropped a queued webhook while paused", { provider })
      return
    }
    const adapter = adapterFor(provider)
    if (!adapter) {
      // Enqueued before a redeploy that turned the provider off; nothing can parse it now.
      logger.warn("Dropping webhook for a provider that is not enabled", { provider })
      return
    }

    let delivery
    try {
      delivery = adapter.parseWebhook({ headers, rawBody: Buffer.from(rawBody, "base64") })
    } catch (error) {
      // The signature verified, so this is the provider sending something unparseable.
      // Retrying cannot fix it.
      logger.error("Failed to parse webhook payload", { error, provider })
      return
    }

    const { deliveryId } = delivery
    logger.info("Processing webhook delivery", { provider, deliveryId, eventCount: delivery.events.length })
    try {
      await processDelivery(provider, delivery, {
        enqueueNotice: this.enqueueNotice.bind(this),
        ...(adapter.confirmEvent && { confirmEvent: adapter.confirmEvent }),
      })
    } catch (error) {
      logger.error("Webhook delivery could not be processed", { error, provider, deliveryId })
      throw error
    }
    logger.info("Webhook delivery processed", { provider, deliveryId })
  }

  /**
   * A queue this process runs, by its Bull name, for the console's retries. A channel queue is
   * opened (and its processor attached) on demand, so a retried send in a channel quiet since
   * boot still drains.
   */
  public queueByName(name: string): Queue.Queue | null {
    if (name === this.webhookQueue.name) return this.webhookQueue
    if (name === this.cleanupQueue.name) return this.cleanupQueue
    if (name.startsWith(CHANNEL_QUEUE_PREFIX)) {
      const channelId = name.slice(CHANNEL_QUEUE_PREFIX.length)
      if (/^[A-Z0-9]+$/.test(channelId)) return this.getChannelQueue(channelId)
    }
    return null
  }

  public async addWebhookJob(provider: ProviderKind, req: RawRequest): Promise<void> {
    const job: WebhookProcessingJob = {
      type: "process_webhook",
      data: { provider, headers: req.headers, rawBody: req.rawBody.toString("base64"), timestamp: Date.now() },
    }
    // A redelivery carries the same body, so the body hash dedupes it the way the provider's
    // delivery id used to — without the route having to know which header holds that id.
    const bodyHash = createHash("sha256").update(req.rawBody).digest("hex")
    await this.webhookQueue.add("process_webhook", job, { jobId: `${provider}:${bodyHash}` })
  }

  /**
   * Put a notice in its channel's outbox, spaced behind what is already waiting there. The job id
   * is the notice's key, so the same notice queued twice is one job.
   */
  public async enqueueNotice(job: OutboxJob, extraDelayMs = 0): Promise<void> {
    const delay = (await this.backlogDelay(job.channelId)) + extraDelayMs
    await this.getChannelQueue(job.channelId).add("deliver_notice", job, { delay, jobId: job.key })
    logger.info("Notice queued", { channelId: job.channelId, noticeKind: job.notice.kind, delay })
  }

  public async addCleanupJob(): Promise<void> {
    await this.cleanupQueue.add("cleanup", {}, { repeat: { cron: DAILY_AT_2AM } })
  }

  /** Job counts per queue, for `/health`; a queue that cannot be read reports its error instead. */
  public async getQueueStats(): Promise<Record<string, JobCounts>> {
    const labeled: [string, Queue.Queue][] = [
      ["webhook", this.webhookQueue],
      ["cleanup", this.cleanupQueue],
      ...[...this.channelQueues].map(([channelId, queue]): [string, Queue.Queue] => [`channel:${channelId}`, queue]),
    ]
    const counted = await Promise.all(labeled.map(async ([label, queue]) => [label, await countJobs(label, queue)]))
    return Object.fromEntries(counted)
  }

  /** Every channel outbox holds its own Redis connections, so shutdown closes those too. */
  public async close(): Promise<void> {
    const queues: Queue.Queue[] = [this.webhookQueue, this.cleanupQueue, ...this.channelQueues.values()]
    await Promise.all(queues.map((queue) => queue.close()))
  }
}

export const queueService = QueueService.getInstance()

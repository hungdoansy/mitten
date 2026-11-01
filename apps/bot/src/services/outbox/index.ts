import type { OutboxJob } from "@/services/outbox/types"
import { queueService } from "@/services/queue"

export type { Notice, OutboxJob } from "@/services/outbox/types"

/**
 * Put a notice in its channel's outbox. The way a use-case service (untrack, tracking) asks for
 * a channel post: the outbox worker renders it and sends it in turn, behind what is already
 * waiting in that channel. Replies to the person who asked go through `slackSender` instead.
 */
export function enqueueNotice(job: OutboxJob, extraDelayMs = 0): Promise<void> {
  return queueService.enqueueNotice(job, extraDelayMs)
}

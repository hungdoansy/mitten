import { BULL_PREFIX, CHANNEL_QUEUE_PREFIX, JOBS, STATIC_QUEUES } from "@/constants/admin"
import { parseProvider, providerName } from "@/providers/types"
import { redisService } from "@/services/redis"
import { NOTICE_KIND, REACTION_ACTION } from "@/services/outbox/types"

/**
 * The bot's Bull queues as the console's Health page shows them, read straight from Redis.
 *
 * Plain reads of Bull's documented key layout (`bull:{queue}:wait` and friends, one hash per
 * job) rather than a Bull `Queue` per queue: there is one send queue per channel, and a Bull
 * queue object holds open connections of its own. Retrying a job goes through the queue service.
 */

export interface QueueCounts {
  name: string
  /** The Slack channel a send queue posts to; null for the bot's fixed queues. */
  channelId: string | null
  waiting: number
  active: number
  delayed: number
  failed: number
}

export interface FailedJob {
  queue: string
  id: string
  name: string
  /** One line saying what the job was for, in the admin's terms. */
  summary: string
  reason: string
  attempts: number
  failedAt: number | null
  channelId: string | null
  prUrl: string | null
}

const redis = () => redisService.getClient()

const key = (queue: string, suffix: string) => `${BULL_PREFIX}:${queue}:${suffix}`

/** The channel id a send queue is named after, or null for any other queue. */
export function channelOfQueue(name: string): string | null {
  return name.startsWith(CHANNEL_QUEUE_PREFIX) ? name.slice(CHANNEL_QUEUE_PREFIX.length) : null
}

/**
 * Every send queue that has ever existed keeps its `:id` counter, so that key names them all.
 * SCAN, never KEYS, on the shared keyspace.
 */
async function channelQueueNames(): Promise<string[]> {
  const names = new Set<string>()
  let cursor = "0"
  do {
    const [next, keys] = await redis().scan(cursor, "MATCH", key(`${CHANNEL_QUEUE_PREFIX}*`, "id"), "COUNT", 500)
    cursor = next
    for (const k of keys) names.add(k.slice(BULL_PREFIX.length + 1, -":id".length))
  } while (cursor !== "0")
  return [...names]
}

/** The bot's fixed queues always; send queues only when they hold something worth seeing. */
export async function queueCounts(): Promise<QueueCounts[]> {
  const names = [...STATIC_QUEUES, ...(await channelQueueNames())]
  const pipeline = redis().pipeline()
  for (const name of names) {
    pipeline.llen(key(name, "wait")).llen(key(name, "active")).zcard(key(name, "delayed")).zcard(key(name, "failed"))
  }
  const replies = (await pipeline.exec()) ?? []
  const count = (i: number) => Number(replies[i]?.[1] ?? 0)

  return names
    .map((name, n) => ({
      name,
      channelId: channelOfQueue(name),
      waiting: count(n * 4),
      active: count(n * 4 + 1),
      delayed: count(n * 4 + 2),
      failed: count(n * 4 + 3),
    }))
    .filter((q) => !q.channelId || q.waiting + q.active + q.delayed + q.failed > 0)
}

type JobData = { data?: Record<string, unknown> } & Record<string, unknown>

/** One line for an outbox notice, in the admin's terms. */
function noticeSummary(notice: Record<string, unknown>): string {
  const str = (v: unknown) => (typeof v === "string" ? v : null)
  switch (notice.kind) {
    case NOTICE_KIND.EVENT:
      return `Post "${str((notice.event as Record<string, unknown> | undefined)?.type) ?? "update"}" to a thread`
    case NOTICE_KIND.JOINED:
      return "Announce someone joining a thread"
    case NOTICE_KIND.TRACKED:
      return 'Post "Now tracking" in a thread'
    case NOTICE_KIND.UNTRACKED:
      return "Confirm an untrack in a thread"
    case NOTICE_KIND.REACTION:
      return `${notice.action === REACTION_ACTION.REMOVE ? "Remove" : "Add"} :${str(notice.emoji) ?? "?"}: on a root message`
    default:
      return "Post to a thread"
  }
}

/** What a failed job was for, from its name and payload. Exported for tests. */
export function summarizeJob(
  name: string,
  data: JobData
): { summary: string; channelId: string | null; prUrl: string | null } {
  const inner = (data.data ?? {}) as Record<string, unknown>
  const str = (v: unknown) => (typeof v === "string" ? v : null)

  switch (name) {
    case JOBS.DELIVER_NOTICE:
      return {
        summary: noticeSummary((data.notice ?? {}) as Record<string, unknown>),
        channelId: str(data.channelId),
        prUrl: str((data.delivery as Record<string, unknown> | undefined)?.prUrl),
      }
    case JOBS.PROCESS_WEBHOOK: {
      const kind = parseProvider(str(inner.provider) ?? "")
      const summary = kind ? `Process a ${providerName(kind)} webhook` : "Process a webhook"
      return { summary, channelId: null, prUrl: null }
    }
    default:
      return { summary: name, channelId: null, prUrl: null }
  }
}

/** The newest failed jobs across every queue, newest first. */
export async function failedJobs(queues: QueueCounts[], limit = 50): Promise<FailedJob[]> {
  const withFailures = queues.filter((q) => q.failed > 0)
  const ids = await Promise.all(withFailures.map((q) => redis().zrevrange(key(q.name, "failed"), 0, limit - 1)))

  const pipeline = redis().pipeline()
  const refs: { queue: string; id: string }[] = []
  withFailures.forEach((q, i) => {
    for (const id of ids[i] ?? []) {
      refs.push({ queue: q.name, id })
      pipeline.hmget(key(q.name, id), "name", "data", "failedReason", "attemptsMade", "finishedOn")
    }
  })
  const replies = (await pipeline.exec()) ?? []

  const jobs = refs.flatMap(({ queue, id }, i): FailedJob[] => {
    const fields = replies[i]?.[1] as (string | null)[] | undefined
    if (!fields?.[0]) return [] // removed between the two reads
    const [name, rawData, reason, attempts, finishedOn] = fields
    let data: JobData = {}
    try {
      data = JSON.parse(rawData ?? "{}") as JobData
    } catch {
      // A payload that does not parse still gets a row, named by its job name.
    }
    return [
      {
        queue,
        id,
        name: name ?? "",
        ...summarizeJob(name ?? "", data),
        reason: firstLine(reason ?? "") || "No reason recorded",
        attempts: Number(attempts ?? 0),
        failedAt: finishedOn ? Number(finishedOn) : null,
      },
    ]
  })

  return jobs.sort((a, b) => (b.failedAt ?? 0) - (a.failedAt ?? 0)).slice(0, limit)
}

function firstLine(text: string): string {
  return text.split("\n", 1)[0]?.trim() ?? ""
}

/**
 * Redis keys and queue names the admin API reads. Bot-internal: the console reaches none of
 * them, only `/admin`.
 */

/** Bull's key prefix; the Health page's queue counts read straight from these keys. */
export const BULL_PREFIX = "bull"

/** The queues the bot always runs. Each channel's outbox is `slack-channel-{channelId}`. */
export const QUEUES = {
  WEBHOOKS: "webhook-processing",
  CLEANUP: "cleanup",
} as const

export const STATIC_QUEUES = [QUEUES.WEBHOOKS, QUEUES.CLEANUP] as const

/**
 * Bull job names. A job added under a name its queue has no processor for waits there forever,
 * with no error, so the code that adds a job and the code that processes it both read these.
 */
export const JOBS = {
  PROCESS_WEBHOOK: "process_webhook",
  DELIVER_NOTICE: "deliver_notice",
  CLEANUP: "cleanup",
} as const
export const CHANNEL_QUEUE_PREFIX = "slack-channel-"

/** When a provider's webhook last arrived, by whether its signature verified. Epoch ms. */
export function lastWebhookKey(provider: string, outcome: "accepted" | "rejected"): string {
  return `webhook_last:${provider}:${outcome}`
}

/** The last check against the hosts (`StaleCheck`), kept until the next one replaces it. */
export const STALE_CHECK_KEY = "stale_check"

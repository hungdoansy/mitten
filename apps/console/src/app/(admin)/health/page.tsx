import { type ChannelRef, type Health, safeExternalUrl } from "@mitten/wire"

import { ActionButton } from "@/components/action-button"
import { BotError } from "@/components/bot-error"
import { NotAuthorized } from "@/components/not-authorized"
import { EmptyState, InlineError } from "@/components/states"
import { Badge, Card, PageHeader, Table, Td, linkClass } from "@/components/ui"
import { requireAdminPage } from "@/lib/auth/guards"
import { botGet } from "@/lib/bot-api"
import { formatDateTime, plural, timeAgo } from "@/lib/format"

import { pauseBot, resumeBot, retryFailed, retryJob } from "../actions"

export const metadata = { title: "Health" }

// Every number here is live state; a page frozen at build time would be wrong at once.
export const dynamic = "force-dynamic"

/** A webhook rejected after the last accepted one, or none accepted in this long, needs a look. */
const QUIET_WEBHOOK_MS = 24 * 60 * 60 * 1000

export default async function HealthPage() {
  const auth = await requireAdminPage()
  if (!auth.ok) return <NotAuthorized reason={auth.reason} />

  const now = Date.now()
  const header = (
    <PageHeader
      title="Health"
      description="Whether every piece mitten depends on answers, how its queues are doing, and what failed."
    />
  )

  const result = await botGet<Health>(auth.session, "/health")
  if (!result.ok) {
    return (
      <>
        {header}
        <BotError error={result.error} />
        <p className="text-sm text-muted">
          Everything on this page, and every action in the console, goes through the bot, so it all waits until the bot
          answers again.
        </p>
      </>
    )
  }
  const { checks, bot, queues, failedJobs: failed, failedPosts, webhooks } = result.data
  const channelLabel = (channel: ChannelRef) => `#${channel.name ?? channel.id}`

  return (
    <>
      {header}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {checks.map((check) => (
          <div key={check.name} className="rounded-xl border border-line bg-raised p-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">{check.name}</span>
              <Badge tone={check.ok ? "ok" : "bad"}>{check.ok ? "OK" : "Down"}</Badge>
            </div>
            <p className="mt-2 text-xs text-muted">{check.detail}</p>
          </div>
        ))}
      </div>

      <Card
        title={bot.paused ? "Paused" : "Running"}
        description={
          bot.paused ? (
            <>
              {bot.paused.byEmail} paused mitten{" "}
              <span title={formatDateTime(bot.paused.at)}>{timeAgo(bot.paused.at, now)}</span>. Webhooks are dropped,
              queued posts are skipped, and Slack commands answer that mitten is paused.
            </>
          ) : (
            "Pausing stops all tracking and posting at once, for every channel, until someone resumes. Nothing that arrives while paused is replayed."
          )
        }
        actions={
          bot.paused ? (
            <ActionButton action={resumeBot} label="Resume" icon="play" pendingLabel="Resuming…" />
          ) : (
            <ActionButton
              action={pauseBot}
              label="Pause mitten"
              icon="pause"
              variant="danger"
              pendingLabel="Pausing…"
              confirm="Pause mitten? It stops posting in every channel and drops webhooks until someone resumes it. Nothing missed is replayed."
            />
          )
        }
      >
        <p className="text-sm text-muted">Takes effect within a few seconds, on every running copy of the bot.</p>
      </Card>

      <Card
        title="Webhooks"
        description="When each host last reached the bot. A rejected delivery means the webhook secret on the host no longer matches the bot's."
        flush
      >
        {webhooks === null ? (
          <p className="px-5 py-4 text-sm text-muted">Redis could not be read.</p>
        ) : (
          <Table head={["Provider", "Last accepted", "Last rejected", "Status"]}>
            {webhooks.map((hook) => {
              const rejectedLast = hook.rejectedAt !== null && (hook.acceptedAt ?? 0) < hook.rejectedAt
              const quiet = hook.acceptedAt === null || now - hook.acceptedAt > QUIET_WEBHOOK_MS
              return (
                <tr key={hook.provider}>
                  <Td className="font-medium">{hook.provider === "gitlab" ? "GitLab" : "GitHub"}</Td>
                  <Td className="text-muted">
                    {hook.acceptedAt ? (
                      <span title={formatDateTime(hook.acceptedAt)}>{timeAgo(hook.acceptedAt, now)}</span>
                    ) : (
                      "Never"
                    )}
                  </Td>
                  <Td className="text-muted">
                    {hook.rejectedAt ? (
                      <span title={formatDateTime(hook.rejectedAt)}>{timeAgo(hook.rejectedAt, now)}</span>
                    ) : (
                      "Never"
                    )}
                  </Td>
                  <Td>
                    {rejectedLast ? (
                      <Badge tone="bad">Signature failing</Badge>
                    ) : quiet ? (
                      <Badge tone="warn">Quiet for a day+</Badge>
                    ) : (
                      <Badge tone="ok">Arriving</Badge>
                    )}
                  </Td>
                </tr>
              )
            })}
          </Table>
        )}
      </Card>

      <Card
        title="Queues"
        description="Jobs per queue. Send queues are one per channel and appear while they hold work."
        flush
      >
        {!queues ? (
          <div className="p-5">
            <InlineError title="Queues">The bot could not read its queues from Redis.</InlineError>
          </div>
        ) : (
          <Table head={["Queue", "Waiting", "Active", "Delayed", "Failed", ""]}>
            {queues.map((queue) => (
              <tr key={queue.name}>
                <Td>
                  <span className="font-mono text-xs">{queue.name}</span>
                  {queue.channel && <span className="ml-2 text-xs text-muted">{channelLabel(queue.channel)}</span>}
                </Td>
                <Td className="tabular-nums text-muted">{queue.waiting}</Td>
                <Td className="tabular-nums text-muted">{queue.active}</Td>
                <Td className="tabular-nums text-muted">{queue.delayed}</Td>
                <Td className={`tabular-nums ${queue.failed ? "font-semibold text-red-ink" : "text-muted"}`}>
                  {queue.failed}
                </Td>
                <Td className="text-right">
                  {queue.failed > 0 && (
                    <ActionButton
                      action={retryFailed.bind(null, queue.name)}
                      label="Retry all"
                      icon="retry"
                      confirm={`Retry all ${queue.failed} failed jobs in ${queue.name}?`}
                    />
                  )}
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <Card
        title="Failed jobs"
        description={
          <>
            The newest failures, with the reason Bull recorded. Failed jobs are kept for 7 days.
            {failedPosts > 0 && (
              <> {plural(failedPosts, "post")} ended failed overall; each thread&rsquo;s page has its history.</>
            )}
          </>
        }
        flush
      >
        {failed.length === 0 ? (
          <div className="p-5">
            <EmptyState>No failed jobs. When a post or a webhook fails after every retry, it shows up here.</EmptyState>
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {failed.map((job) => {
              const prUrl = safeExternalUrl(job.prUrl)
              return (
                <li key={`${job.queue}:${job.id}`} className="flex flex-wrap items-start gap-x-4 gap-y-2 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">
                      {job.summary}
                      {job.channel && <span className="font-normal text-muted"> in {channelLabel(job.channel)}</span>}
                    </p>
                    <p className="mt-1 font-mono text-xs break-words text-red-ink">{job.reason}</p>
                    <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-faint">
                      <span className="font-mono">
                        {job.queue} · #{job.id}
                      </span>
                      <span>{plural(job.attempts, "attempt")}</span>
                      {job.failedAt && <span title={formatDateTime(job.failedAt)}>{timeAgo(job.failedAt, now)}</span>}
                      {prUrl && (
                        <a href={prUrl} target="_blank" rel="noreferrer" className={linkClass}>
                          {prUrl.replace(/^https?:\/\//, "")}
                        </a>
                      )}
                    </p>
                  </div>
                  <ActionButton action={retryJob.bind(null, job.queue, job.id)} label="Retry" icon="retry" />
                </li>
              )
            })}
          </ul>
        )}
      </Card>
    </>
  )
}

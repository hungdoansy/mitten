import Link from "next/link"
import { notFound } from "next/navigation"

import { TIMELINE_LIMIT, type TrackingDetail } from "@mitten/wire"

import { ActionButton } from "@/components/action-button"
import { BotError } from "@/components/bot-error"
import { Icon } from "@/components/icons"
import { NotAuthorized } from "@/components/not-authorized"
import { EmptyState } from "@/components/states"
import { StatusBadge } from "@/components/status-badge"
import { Badge, Card, ExternalLink, PageHeader } from "@/components/ui"
import { requireAdminPage } from "@/lib/auth/guards"
import { botGet } from "@/lib/bot-api"
import { config } from "@/lib/config"
import { formatDateTime, plural, prLabel, timeAgo } from "@/lib/format"
import { channelPermalink, threadPermalink } from "@/lib/slack/threads"

import { stopTrackings } from "../../actions"

export const metadata = { title: "Pull request" }

export const dynamic = "force-dynamic"

export default async function TrackingPage({ params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdminPage()
  if (!auth.ok) return <NotAuthorized reason={auth.reason} />

  const id = Number((await params).id)
  if (!Number.isInteger(id) || id < 1) notFound()

  const result = await botGet<TrackingDetail>(auth.session, `/trackings/${id}`)
  if (!result.ok && result.status === 404) notFound()
  if (!result.ok) return <BotError error={result.error} />
  const tracking = result.data

  const workspaceId = config.slack.teamId
  const channelName = tracking.channel.name
  const threadUrl = threadPermalink({ workspaceId, channelId: tracking.channel.id, threadTs: tracking.threadTs })
  const channelUrl = channelPermalink({ workspaceId, channelId: tracking.channel.id })
  const prUrl = tracking.url
  const creator = tracking.createdBy?.person
  const now = Date.now()

  return (
    <>
      <div>
        <Link href="/threads" className="inline-flex items-center gap-1 text-xs text-muted hover:text-fg">
          <Icon name="arrowLeft" className="size-3.5" />
          Pull requests
        </Link>
      </div>

      <PageHeader
        title={prLabel(tracking)}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={tracking.trackingStatus} />
            {prUrl && <ExternalLink href={prUrl}>Open on {tracking.host}</ExternalLink>}
          </span>
        }
        actions={
          tracking.trackingStatus === "TRACKING" && (
            <ActionButton
              action={stopTrackings.bind(null, [tracking.id])}
              label="Stop tracking"
              icon="stop"
              variant="danger"
              confirm={`Stop tracking ${prLabel(tracking)} in ${channelName ? `#${channelName}` : "this channel"}? mitten confirms in the thread and posts nothing more there.`}
            />
          )
        }
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Where it posts" className="lg:col-span-1">
          <dl className="grid gap-4 text-sm">
            <Field label="Channel">
              {channelUrl ? (
                <ExternalLink href={channelUrl}>{channelName ? `#${channelName}` : tracking.channel.id}</ExternalLink>
              ) : (
                tracking.channel.id
              )}
            </Field>
            <Field label="Thread">
              {threadUrl ? (
                <ExternalLink href={threadUrl}>Open in Slack</ExternalLink>
              ) : (
                "None yet — posts go to the channel"
              )}
            </Field>
            <Field label="Tracked by">
              {tracking.createdBy?.id ? (
                <span className="flex items-center gap-2">
                  {creator?.avatarUrl && (
                    // A Slack CDN avatar; next/image would need the host allowlisted for a 20px icon.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={creator.avatarUrl} alt="" className="size-5 rounded" />
                  )}
                  {creator?.name ?? tracking.createdBy?.id}
                </span>
              ) : (
                "Unknown"
              )}
            </Field>
            <Field label="Tracked">
              <span title={formatDateTime(tracking.createdAt)}>{timeAgo(tracking.createdAt, now)}</span>
            </Field>
            <Field label="Posts">
              {tracking.delivered} delivered
              {tracking.failed > 0 && <span className="text-red-ink"> · {tracking.failed} failed</span>}
            </Field>
          </dl>
        </Card>

        <Card
          title="Timeline"
          // In the actions slot, not a description, so this header stays one line like its neighbor's.
          actions={
            tracking.timeline.length > 0 && (
              <span className="text-xs text-muted">
                {tracking.timeline.length === TIMELINE_LIMIT
                  ? `Newest ${TIMELINE_LIMIT}`
                  : `${plural(tracking.timeline.length, "post")}, newest first`}
              </span>
            )
          }
          className="lg:col-span-2"
          flush
        >
          {tracking.timeline.length === 0 ? (
            <div className="p-5">
              <EmptyState>
                Nothing posted yet. Pushes, reviews, comments, merges and closes on this pull request post here as they
                happen.
              </EmptyState>
            </div>
          ) : (
            <ol className="px-5 py-4">
              {tracking.timeline.map((post, index) => (
                <li key={post.id} className="relative flex gap-4 pb-4 last:pb-0">
                  {/*
                    Each post draws the line down to the next one, from its own dot's center, so the
                    line and the dots share one axis whatever a row's height.
                  */}
                  {index < tracking.timeline.length - 1 && (
                    <span
                      aria-hidden="true"
                      className="absolute top-3 -bottom-1.5 left-[4.5px] border-l border-dashed border-line-strong"
                    />
                  )}
                  <span
                    aria-hidden="true"
                    className={`relative mt-1.5 size-2.5 shrink-0 rounded-full ring-4 ring-raised ${
                      post.deliveryStatus === "DELIVERED"
                        ? "bg-ok"
                        : post.deliveryStatus === "FAILED"
                          ? "bg-red"
                          : "bg-faint"
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-medium">{post.eventType}</span>
                      {post.deliveryStatus !== "DELIVERED" && (
                        <Badge tone={post.deliveryStatus === "FAILED" ? "bad" : "neutral"}>
                          {post.deliveryStatus.toLowerCase()}
                        </Badge>
                      )}
                      {post.retryCount > 0 && (
                        <span className="text-xs text-faint">{plural(post.retryCount, "retry", "retries")}</span>
                      )}
                      <span className="ml-auto text-xs text-faint" title={formatDateTime(post.createdAt)}>
                        {timeAgo(post.createdAt, now)}
                      </span>
                    </p>
                    {post.errorMessage && (
                      <p className="mt-1 font-mono text-xs break-words text-red-ink">{post.errorMessage}</p>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
    </>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium text-faint">{label}</dt>
      <dd className="mt-1">{children}</dd>
    </div>
  )
}

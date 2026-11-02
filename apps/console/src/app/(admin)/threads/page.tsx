import Link from "next/link"

import {
  DEFAULT_PAGE_SIZE,
  type TrackingList,
  parseChannelFilter,
  parseFlag,
  parsePrQuery,
  parseProviderFilter,
  parseSlackUserId,
  parseStatusFilter,
} from "@mitten/wire"

import { ActionButton } from "@/components/action-button"
import { BotError } from "@/components/bot-error"
import { Icon } from "@/components/icons"
import { NotAuthorized } from "@/components/not-authorized"
import { DegradedNotice, EmptyState } from "@/components/states"
import { StatusBadge } from "@/components/status-badge"
import { Badge, Card, PageHeader, Pager, Table, Td, linkClass } from "@/components/ui"
import { requireAdminPage } from "@/lib/auth/guards"
import { botGet } from "@/lib/bot-api"
import { config } from "@/lib/config"
import { QUIET_AFTER_DAYS, formatDateTime, plural, prLabel, timeAgo } from "@/lib/format"
import { channelPermalink, threadPermalink } from "@/lib/slack/threads"

import { checkStale, stopTrackings } from "../actions"

import { ThreadFilters } from "./thread-filters"

export const metadata = { title: "Pull requests" }

// Asks the bot per request. Tracked PRs change on every webhook, so a page frozen into the
// build output would be wrong within minutes of a deploy.
export const dynamic = "force-dynamic"

/**
 * Every tracking, filterable, with a way to stop the ones that should not be posting.
 *
 * Stopping is the only change made from here, and it goes through the bot. The thread mapping
 * itself is never edited: it is established by the webhook flow when a PR is first announced,
 * and a `thread_ts` changed here would leave the row pointing at a Slack message that no longer
 * anchors anything.
 */
export default async function ThreadsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  // Guarded here as well as in the layout. App Router layouts are not re-executed on
  // client-side navigation, so a layout-only check can go stale within a session, and
  // partial RSC renders do not re-run ancestor layouts. One layer is one change away
  // from none.
  const auth = await requireAdminPage()
  if (!auth.ok) return <NotAuthorized reason={auth.reason} />

  const params = await searchParams
  // Read here only to fill the filter form and build links; the bot parses them again itself.
  const query = parsePrQuery(params.q)
  const provider = parseProviderFilter(params.provider)
  const channel = parseChannelFilter(params.channel)
  const status = parseStatusFilter(params.status)
  const quiet = parseFlag(params.quiet)
  const stale = parseFlag(params.stale)
  const startedBy = parseSlackUserId(params.startedBy)

  const header = (
    <PageHeader
      title="Pull requests"
      description="Every tracked pull request and merge request, where its updates post, and when it last posted."
      actions={<ActionButton action={checkStale} label="Check against hosts" icon="search" pendingLabel="Checking…" />}
    />
  )

  const result = await botGet<TrackingList>(auth.session, "/trackings", params)
  if (!result.ok) {
    return (
      <>
        {header}
        <BotError error={result.error} />
      </>
    )
  }
  const { total, page, size, rows, channels: channelOptions, stopIds, staleCheck, slackUnavailable } = result.data

  // Non-empty by the time this line runs: `requireAdminPage` above returns
  // `workspace-unconfigured` while it is unset, so an unconfigured console renders the
  // 403 rather than this page. The null branches on the link helpers below are
  // therefore defensive, not a state a reader reaches.
  const workspaceId = config.slack.teamId
  const lastPage = Math.max(1, Math.ceil(total / size))
  const now = Date.now()

  const pageHref = (target: number, targetSize = size) => {
    const qs = new URLSearchParams()
    if (typeof params.q === "string" && query) qs.set("q", params.q.trim())
    if (provider) qs.set("provider", provider)
    if (channel) qs.set("channel", channel)
    if (status) qs.set("status", status)
    if (quiet) qs.set("quiet", "1")
    if (stale) qs.set("stale", "1")
    if (startedBy) qs.set("startedBy", startedBy)
    if (targetSize !== DEFAULT_PAGE_SIZE) qs.set("size", String(targetSize))
    if (target > 1) qs.set("page", String(target))
    const s = qs.toString()
    return s ? `/threads?${s}` : "/threads"
  }
  const filtered = Boolean(query || provider || channel || status || quiet || stale || startedBy)

  return (
    <>
      {header}

      <ThreadFilters
        q={typeof params.q === "string" && query ? params.q.trim() : ""}
        provider={provider ?? ""}
        channel={channel ?? ""}
        channels={channelOptions}
        status={status ?? ""}
        quiet={quiet}
        stale={stale}
        startedBy={startedBy}
        quietDays={QUIET_AFTER_DAYS}
        size={size === DEFAULT_PAGE_SIZE ? null : size}
      />

      {stale && !staleCheck && (
        <DegradedNotice>
          No check has run yet. &ldquo;Check against hosts&rdquo; asks GitHub and GitLab about every tracked PR.
        </DegradedNotice>
      )}
      {stale && staleCheck && (
        <p className="text-sm text-muted">
          From the check {timeAgo(staleCheck.checkedAt, now)}: {plural(staleCheck.checked, "PR")} asked about
          {staleCheck.unreachable ? `, ${staleCheck.unreachable} could not be checked` : ""}.
        </p>
      )}
      {slackUnavailable && (
        <DegradedNotice>
          Slack could not be reached, so channels without a stored name are shown as ids. Everything else on this page
          is current.
        </DegradedNotice>
      )}

      {/*
        Keyed on `total`, not on `rows.length`. Those differ on a page past the end —
        `?page=3` of a two-page list has no items while 64 PRs are tracked — and an
        emptiness message chosen by `rows.length` tells that reader nothing is tracked
        at all, which is both false and unactionable.
      */}
      {total === 0 ? (
        <EmptyState>
          {filtered ? (
            <>
              No tracked pull requests match this filter.{" "}
              <Link href="/threads" className={linkClass}>
                Clear it
              </Link>{" "}
              to see all of them.
            </>
          ) : (
            <>
              No pull requests are being tracked yet. Post <code className="font-mono">review &lt;pr url&gt;</code> in a
              channel mitten is in — tracking starts in Slack, and this screen shows where each one posts.
            </>
          )}
        </EmptyState>
      ) : rows.length === 0 ? (
        <EmptyState>
          Page {page} is past the end of {lastPage === 1 ? "this list" : `these ${lastPage} pages`}.{" "}
          <Link href={pageHref(1)} className={linkClass}>
            Back to the first page
          </Link>
          .
        </EmptyState>
      ) : (
        <Card
          title={plural(total, "tracked pull request")}
          actions={
            stopIds.length > 0 && (
              <ActionButton
                action={stopTrackings.bind(null, stopIds)}
                label={`Stop all ${stopIds.length}`}
                icon="stop"
                variant="danger"
                confirm={`Stop tracking ${plural(stopIds.length, "pull request")}? mitten confirms in each thread and posts nothing more there.`}
              />
            )
          }
          flush
        >
          <Table head={["Pull request", "Status", "Channel", "Last post", ""]}>
            {rows.map((row) => {
              const prUrl = row.url
              const channelName = row.channel.name
              const threadUrl = threadPermalink({ workspaceId, channelId: row.channel.id, threadTs: row.threadTs })
              const channelUrl = channelPermalink({ workspaceId, channelId: row.channel.id })
              const lastPost = row.lastPostAt
              const closedAs = row.closedAs
              return (
                <tr key={row.id} className="group">
                  <Td>
                    <Link href={`/threads/${row.id}`} className="font-medium group-hover:underline">
                      {prLabel(row)}
                    </Link>
                    {prUrl && (
                      <a
                        href={prUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="ml-1.5 inline-flex align-middle text-faint hover:text-fg"
                        title="Open on the host"
                        aria-label="Open on the host"
                      >
                        <Icon name="arrowUpRight" className="size-3.5" />
                      </a>
                    )}
                  </Td>
                  <Td>
                    <span className="flex flex-wrap gap-1.5">
                      <StatusBadge status={row.trackingStatus} />
                      {closedAs && <Badge tone="warn">PR {closedAs}</Badge>}
                    </span>
                  </Td>
                  <Td className="text-muted">
                    {threadUrl ? (
                      <a href={threadUrl} target="_blank" rel="noreferrer" className="hover:text-fg">
                        {channelName ? `#${channelName}` : row.channel.id}
                      </a>
                    ) : (
                      // Distinguishable from a blank cell on purpose: "no thread yet" is a
                      // real state — updates post at channel level until the PR is announced.
                      <span>
                        {channelUrl ? (
                          <a href={channelUrl} target="_blank" rel="noreferrer" className="hover:text-fg">
                            {channelName ? `#${channelName}` : row.channel.id}
                          </a>
                        ) : (
                          row.channel.id
                        )}
                        <span className="ml-1.5 text-xs text-faint">no thread yet</span>
                      </span>
                    )}
                  </Td>
                  <Td className="text-xs whitespace-nowrap text-muted">
                    {lastPost ? (
                      <span title={formatDateTime(lastPost)}>{timeAgo(lastPost, now)}</span>
                    ) : (
                      <span className="text-faint" title={`Updated ${formatDateTime(row.updatedAt)}`}>
                        Nothing yet
                      </span>
                    )}
                  </Td>
                  <Td className="text-right">
                    <Link
                      href={`/threads/${row.id}`}
                      className="inline-flex items-center gap-1 text-xs text-faint hover:text-fg"
                    >
                      Details
                      <Icon name="arrowRight" className="size-3" />
                    </Link>
                  </Td>
                </tr>
              )
            })}
          </Table>
          <Pager page={page} total={total} pageSize={size} href={pageHref} />
        </Card>
      )}
    </>
  )
}

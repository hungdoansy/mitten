import Link from "next/link"
import { notFound } from "next/navigation"

import { DEFAULT_PAGE_SIZE, type UserDetail, parseSlackUserId, safeExternalUrl } from "@mitten/wire"

import { ActionButton } from "@/components/action-button"
import { RecentSwitchProvider, SwitchCallout, SwitchHighlight } from "@/components/recent-switch"
import { BotError } from "@/components/bot-error"
import { Icon } from "@/components/icons"
import { NotAuthorized } from "@/components/not-authorized"
import { EmptyState } from "@/components/states"
import { Badge, Card, ExternalLink, PageHeader, Pager, linkClass } from "@/components/ui"
import { requireAdminPage } from "@/lib/auth/guards"
import { botGet } from "@/lib/bot-api"
import { formatDateTime, gitProfileUrl, plural, timeAgo } from "@/lib/format"

import { setUserTracking } from "../../actions"
import { KIND_LABELS, activityText, trackingLabel, trackingSource } from "../labels"

export const metadata = { title: "User" }

export const dynamic = "force-dynamic"

const PROVIDERS = { GITHUB: "GitHub", GITLAB: "GitLab" } as const

/** One person: their kind, their tracking switch, their linked accounts and 90 days of activity. */
export default async function UserPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const auth = await requireAdminPage()
  if (!auth.ok) return <NotAuthorized reason={auth.reason} />

  const id = parseSlackUserId((await params).id)
  if (!id) notFound()
  const query = await searchParams

  const result = await botGet<UserDetail>(auth.session, `/users/${id}`, query)
  if (!result.ok && result.status === 404) notFound()
  if (!result.ok) return <BotError error={result.error} />
  const { user, defaultForKind, trackingsStarted, activity } = result.data
  const name = user.name ?? user.id
  const now = Date.now()
  const on = user.tracking.mayTrack

  const pageHref = (target: number, targetSize = activity.size) => {
    const qs = new URLSearchParams()
    if (targetSize !== DEFAULT_PAGE_SIZE) qs.set("size", String(targetSize))
    if (target > 1) qs.set("page", String(target))
    const s = qs.toString()
    return s ? `/users/${id}?${s}` : `/users/${id}`
  }

  const turnOff = `Turn off tracking for ${name}? They can still stop PRs they started.${
    user.trackingNow > 0
      ? ` Their ${plural(user.trackingNow, "tracked PR")} keep posting; stop them from Pull requests if you want.`
      : ""
  }`

  return (
    <>
      <div>
        <Link href="/users" className="inline-flex items-center gap-1 text-xs text-muted hover:text-fg">
          <Icon name="arrowLeft" className="size-3.5" />
          Users
        </Link>
      </div>

      <PageHeader
        title={name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge tone={user.kind === "MEMBER" ? "neutral" : "info"}>{KIND_LABELS[user.kind]}</Badge>
            <span>
              First seen {timeAgo(user.firstSeenAt, now)}, last active {timeAgo(user.lastActiveAt, now)}
            </span>
          </span>
        }
      />

      <RecentSwitchProvider>
        <SwitchCallout />
        <Card title="Tracking PRs">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-sm font-medium">
                <SwitchHighlight id={user.id}>
                  <Badge tone={on ? "ok" : "neutral"}>{trackingLabel(user.tracking, user.kind)}</Badge>
                </SwitchHighlight>
                {on ? `${name} can track PRs.` : `${name} cannot track PRs.`}
              </p>
              <p className="mt-1 text-xs text-muted">{trackingSource(user.tracking, user.kind, defaultForKind)}</p>
              {user.refusedAt && (
                <p className="mt-1 text-xs text-warn">
                  Refused {timeAgo(user.refusedAt, now)}. Turning them on sends them a DM saying they can track now.
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {on ? (
                <ActionButton
                  action={setUserTracking.bind(null, user.id, false)}
                  label="Turn off"
                  variant="danger"
                  confirm={turnOff}
                  announces={user.id}
                />
              ) : (
                <ActionButton
                  action={setUserTracking.bind(null, user.id, true)}
                  label="Turn on"
                  variant="primary"
                  confirm={`Let ${name} track PRs? mitten reads PRs with its own access, so whatever they track shows in the channel, private repositories included.`}
                  announces={user.id}
                />
              )}
              {user.tracking.source === "admin" && (
                <ActionButton
                  action={setUserTracking.bind(null, user.id, null)}
                  label={`Reset to default (${defaultForKind ? "on" : "off"})`}
                  announces={user.id}
                />
              )}
            </div>
          </div>
        </Card>
      </RecentSwitchProvider>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Accounts and PRs" className="lg:col-span-1">
          <dl className="grid gap-4 text-sm">
            <div className="grid gap-1">
              <dt className="text-xs font-medium text-muted">Linked accounts</dt>
              <dd>
                {user.accounts.length === 0
                  ? "None"
                  : user.accounts.map((account) => (
                      <span key={account.provider} className="mr-3 inline-flex items-center gap-1">
                        <span className="text-faint">{PROVIDERS[account.provider]}</span>
                        <ExternalLink href={gitProfileUrl(account.host, account.username)}>
                          <span className="font-mono text-xs">{account.username}</span>
                        </ExternalLink>
                      </span>
                    ))}
              </dd>
            </div>
            <div className="grid gap-1">
              <dt className="text-xs font-medium text-muted">PRs they started</dt>
              <dd>
                {trackingsStarted === 0 ? (
                  "None"
                ) : (
                  <Link href={`/threads?startedBy=${user.id}`} className={linkClass}>
                    {plural(trackingsStarted, "PR")}, {user.trackingNow} still tracking
                  </Link>
                )}
              </dd>
            </div>
          </dl>
        </Card>

        <Card
          title="Activity"
          actions={<span className="text-xs text-muted">Last 90 days, newest first</span>}
          className="lg:col-span-2"
          flush
        >
          {activity.total === 0 ? (
            <div className="p-5">
              <EmptyState>Nothing in the last 90 days.</EmptyState>
            </div>
          ) : (
            <>
              <ol className="divide-y divide-line">
                {activity.rows.map((row) => {
                  const prUrl = safeExternalUrl(row.prUrl)
                  return (
                    <li
                      key={row.id}
                      className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-5 py-3"
                    >
                      <span className="text-sm">
                        {activityText(row)}
                        {prUrl && (
                          <>
                            {" "}
                            <ExternalLink href={prUrl}>{prUrl.replace(/^https?:\/\//, "")}</ExternalLink>
                          </>
                        )}
                        {row.channel && (
                          <span className="text-muted">
                            {" "}
                            in {row.channel.name ? `#${row.channel.name}` : row.channel.id}
                          </span>
                        )}
                      </span>
                      <span className="text-xs text-faint" title={formatDateTime(row.at)}>
                        {timeAgo(row.at, now)}
                      </span>
                    </li>
                  )
                })}
              </ol>
              <Pager page={activity.page} total={activity.total} pageSize={activity.size} href={pageHref} />
            </>
          )}
        </Card>
      </div>
    </>
  )
}

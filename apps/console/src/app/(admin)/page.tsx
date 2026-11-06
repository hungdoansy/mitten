import Link from "next/link"

import { type Overview as OverviewData, PROVIDERS } from "@mitten/wire"

import { BotError } from "@/components/bot-error"
import { Icon } from "@/components/icons"
import { NotAuthorized } from "@/components/not-authorized"
import { PausedNotice } from "@/components/paused-notice"
import { EmptyState } from "@/components/states"
import { Badge, Card, PageHeader, StatCard } from "@/components/ui"
import { requireAdminPage } from "@/lib/auth/guards"
import { botGet } from "@/lib/bot-api"
import { QUIET_AFTER_DAYS, plural, prLabel, timeAgo } from "@/lib/format"

export const metadata = { title: "Overview" }

// Asks the bot on every request rather than at build time. Without this the counts below
// would be frozen into the build output, and `next build` would need a running bot.
export const dynamic = "force-dynamic"

export default async function Overview() {
  // Guarded here as well as in the layout. App Router layouts are not re-executed on
  // client-side navigation, so a layout-only check can go stale within a session, and
  // partial RSC renders do not re-run ancestor layouts. One layer is one change away
  // from none.
  const auth = await requireAdminPage()
  if (!auth.ok) return <NotAuthorized reason={auth.reason} />

  const now = Date.now()
  const header = (
    <PageHeader
      title="Overview"
      description="How mitten is doing in this workspace: what it tracks, what it posted, and what needs a look."
    />
  )

  const result = await botGet<OverviewData>(auth.session, "/overview")
  if (!result.ok) {
    return (
      <>
        {header}
        <BotError error={result.error} />
      </>
    )
  }
  const { checks, paused, failedJobs, staleCheck, tracking, allTracked, linked, posted24h, failed24h, quiet, recent } =
    result.data
  const stale = staleCheck ? staleCheck.stale : null
  const unhealthy = checks.filter((c) => !c.ok)

  return (
    <>
      {header}

      {paused && <PausedNotice paused={paused} />}

      <Link
        href="/health"
        className={`flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border px-4 py-3 text-sm transition-colors ${
          unhealthy.length ? "border-red/40 bg-red-soft" : "border-line bg-raised hover:border-line-strong"
        }`}
      >
        <span className="font-medium">
          {unhealthy.length ? `${plural(unhealthy.length, "check")} failing` : "All systems normal"}
        </span>
        {checks.map((check) => (
          <Badge key={check.name} tone={check.ok ? "ok" : "bad"}>
            {check.name}
          </Badge>
        ))}
        <span className="ml-auto inline-flex items-center gap-1 text-xs text-muted">
          Health
          <Icon name="arrowRight" className="size-3" />
        </span>
      </Link>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Tracking now"
          value={tracking}
          hint={`${allTracked} tracked all time`}
          href="/threads?status=TRACKING"
        />
        <StatCard
          label="Posted, last 24h"
          value={posted24h}
          hint={failed24h ? `${failed24h} failed` : "None failed"}
          tone={failed24h ? "warn" : undefined}
          href="/usage"
        />
        <StatCard
          label="Failed jobs"
          value={failedJobs ?? "—"}
          hint={failedJobs === null ? "Redis unreachable" : "Across every queue"}
          tone={failedJobs ? "bad" : failedJobs === 0 ? "ok" : "warn"}
          href="/health"
        />
        <StatCard
          label="Linked accounts"
          value={Object.values(linked).reduce((sum, count) => sum + count, 0)}
          hint={Object.values(PROVIDERS)
            .map(({ column, name }) => `${linked[column]} ${name}`)
            .join(" · ")}
          href="/accounts"
        />
      </dl>

      {allTracked === 0 ? (
        <EmptyState>
          mitten is connected but nothing is tracked yet. Post <code className="font-mono">review &lt;pr url&gt;</code>{" "}
          in a channel mitten is in, and updates start arriving in its thread.
        </EmptyState>
      ) : (
        <div className="grid gap-6 lg:grid-cols-5">
          <Card title="Recent posts" className="lg:col-span-3" flush>
            {recent.length === 0 ? (
              <p className="px-5 py-6 text-sm text-muted">
                No posts recorded yet. They appear here as webhooks arrive for tracked pull requests.
              </p>
            ) : (
              <ul className="divide-y divide-line">
                {recent.map((post) => (
                  <li key={post.id} className="flex items-center gap-3 px-5 py-3 text-sm">
                    <Badge
                      tone={
                        post.deliveryStatus === "DELIVERED"
                          ? "ok"
                          : post.deliveryStatus === "FAILED"
                            ? "bad"
                            : "neutral"
                      }
                    >
                      {post.eventType}
                    </Badge>
                    <Link
                      href={`/threads/${post.tracking.id}`}
                      className="min-w-0 flex-1 truncate font-medium hover:underline"
                    >
                      {prLabel(post.tracking)}
                    </Link>
                    <span className="text-xs whitespace-nowrap text-faint">{timeAgo(post.updatedAt, now)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Needs a look" className="lg:col-span-2" flush>
            <ul className="divide-y divide-line text-sm">
              <Attention
                tone={failedJobs ? "bad" : "ok"}
                href="/health"
                text={failedJobs ? `${plural(failedJobs, "failed job")} waiting for a retry` : "No failed jobs"}
              />
              <Attention
                tone={quiet ? "warn" : "ok"}
                href="/threads?status=TRACKING&quiet=1"
                text={
                  quiet
                    ? `${plural(quiet, "tracking")} quiet for ${QUIET_AFTER_DAYS}+ days`
                    : `Nothing quiet for ${QUIET_AFTER_DAYS}+ days`
                }
              />
              <Attention
                tone={stale === null ? "neutral" : stale ? "warn" : "ok"}
                href="/threads?stale=1"
                text={
                  stale === null
                    ? "Not checked against GitHub / GitLab yet"
                    : stale
                      ? `${plural(stale, "tracking")} on a merged or closed PR`
                      : "Every tracked PR is still open"
                }
                sub={staleCheck ? `Checked ${timeAgo(staleCheck.checkedAt, now)}` : undefined}
              />
            </ul>
          </Card>
        </div>
      )}
    </>
  )
}

function Attention({
  tone,
  href,
  text,
  sub,
}: {
  tone: "ok" | "warn" | "bad" | "neutral"
  href: string
  text: string
  sub?: string
}) {
  const dot = { ok: "bg-ok", warn: "bg-warn", bad: "bg-red", neutral: "bg-faint" }[tone]
  return (
    <li>
      <Link href={href} className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-sunken">
        <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${dot}`} />
        <span className="flex-1">
          {text}
          {sub && <span className="block text-xs text-faint">{sub}</span>}
        </span>
        <Icon name="arrowRight" className="size-4 text-faint" />
      </Link>
    </li>
  )
}

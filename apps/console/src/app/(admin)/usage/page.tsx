import { USAGE_DAYS as DAYS, USAGE_WEEKS as WEEKS, type Usage } from "@mitten/wire"

import { BotError } from "@/components/bot-error"
import { NotAuthorized } from "@/components/not-authorized"
import { EmptyState } from "@/components/states"
import { Card, PageHeader } from "@/components/ui"
import { requireAdminPage } from "@/lib/auth/guards"
import { botGet } from "@/lib/bot-api"
import { plural } from "@/lib/format"
import { bucketKey, fill, lastDays, lastWeeks, shortDate } from "@/lib/usage"

export const metadata = { title: "Usage" }

export const dynamic = "force-dynamic"

export default async function UsagePage() {
  const auth = await requireAdminPage()
  if (!auth.ok) return <NotAuthorized reason={auth.reason} />

  const now = Date.now()
  const result = await botGet<Usage>(auth.session, "/usage")
  if (!result.ok) return <BotError error={result.error} />
  const { weekly, daily, repos, channels, events } = result.data

  const weeklySeries = fill(lastWeeks(WEEKS, now), new Map(weekly.map((r) => [bucketKey(new Date(r.bucket)), r.count])))
  const dailyKeys = lastDays(DAYS, now)
  const byStatus = (status: string) =>
    new Map(daily.filter((r) => r.status === status).map((r) => [bucketKey(new Date(r.bucket)), r.count]))
  const delivered = fill(dailyKeys, byStatus("DELIVERED"))
  const failed = fill(dailyKeys, byStatus("FAILED"))

  const totalEvents = events.reduce((sum, e) => sum + e.count, 0)

  return (
    <>
      <PageHeader
        title="Usage"
        description="How much mitten is used: new trackings, posts per day, and where it is busiest."
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card
          title="New trackings per week"
          description={`${plural(
            weeklySeries.reduce((s, w) => s + w.value, 0),
            "tracking"
          )} in the last ${WEEKS} weeks`}
        >
          <Bars
            series={weeklySeries.map((w) => ({
              label: shortDate(w.key),
              parts: [{ value: w.value, className: "bg-red" }],
            }))}
          />
        </Card>

        <Card
          title="Posts per day"
          description={
            <span className="flex flex-wrap gap-3">
              <Legend className="bg-ok" label="Delivered" />
              <Legend className="bg-red" label="Failed" />
              <span>Last {DAYS} days</span>
            </span>
          }
        >
          <Bars
            series={dailyKeys.map((key, i) => ({
              label: shortDate(key),
              parts: [
                { value: delivered[i]?.value ?? 0, className: "bg-ok" },
                { value: failed[i]?.value ?? 0, className: "bg-red" },
              ],
            }))}
          />
        </Card>

        <Card title="Busiest repositories" description="By trackings, all time">
          <Ranking
            rows={repos.map((r) => ({
              label: r.repoPath,
              value: r.count,
            }))}
          />
        </Card>

        <Card title="Busiest channels" description="By trackings, all time">
          <Ranking
            rows={channels.map((c) => ({
              label: `#${c.channel.name ?? c.channel.id}`,
              value: c.count,
            }))}
          />
        </Card>

        <Card
          title="What gets posted"
          description={`${plural(totalEvents, "post")} in the last 30 days, by event`}
          className="lg:col-span-2"
        >
          <Ranking rows={events.map((e) => ({ label: e.eventType, value: e.count }))} />
        </Card>
      </div>
    </>
  )
}

/** A bar chart in plain boxes: one column per bucket, stacked parts, the total on hover. */
function Bars({ series }: { series: { label: string; parts: { value: number; className: string }[] }[] }) {
  const totals = series.map((s) => s.parts.reduce((sum, p) => sum + p.value, 0))
  const max = Math.max(1, ...totals)
  if (totals.every((t) => t === 0))
    return <p className="py-10 text-center text-sm text-muted">Nothing in this window yet.</p>

  return (
    <div>
      <div
        className="flex h-40 items-end gap-1.5"
        role="img"
        aria-label={series.map((s, i) => `${s.label}: ${totals[i]}`).join(", ")}
      >
        {series.map((s, i) => (
          <div
            key={s.label}
            className="group relative flex h-full flex-1 flex-col justify-end"
            title={`${s.label}: ${totals[i]}`}
          >
            <span className="pointer-events-none absolute -top-5 left-1/2 -translate-x-1/2 text-[10px] text-muted tabular-nums opacity-0 group-hover:opacity-100">
              {totals[i]}
            </span>
            <div className="flex flex-col-reverse overflow-hidden rounded-t-[3px]">
              {s.parts.map((part, j) => (
                <div
                  key={j}
                  className={`${part.className} transition-opacity group-hover:opacity-80`}
                  style={{ height: `${(part.value / max) * 160}px` }}
                />
              ))}
            </div>
            {totals[i] === 0 && <div className="h-px bg-line-strong" />}
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between text-[10px] text-faint">
        <span>{series[0]?.label}</span>
        <span>{series.at(-1)?.label}</span>
      </div>
    </div>
  )
}

function Ranking({ rows }: { rows: { label: string; value: number }[] }) {
  if (rows.length === 0) return <EmptyState>Nothing recorded yet.</EmptyState>
  const max = Math.max(1, ...rows.map((r) => r.value))
  return (
    <ul className="flex flex-col gap-2.5">
      {rows.map((row) => (
        <li key={row.label} className="grid grid-cols-[minmax(0,12rem)_1fr_auto] items-center gap-3 text-sm">
          <span className="truncate font-mono text-xs" title={row.label}>
            {row.label}
          </span>
          <span className="h-2 overflow-hidden rounded-full bg-sunken">
            <span className="block h-full rounded-full bg-red/80" style={{ width: `${(row.value / max) * 100}%` }} />
          </span>
          <span className="text-xs text-muted tabular-nums">{row.value}</span>
        </li>
      ))}
    </ul>
  )
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden="true" className={`size-2 rounded-sm ${className}`} />
      {label}
    </span>
  )
}

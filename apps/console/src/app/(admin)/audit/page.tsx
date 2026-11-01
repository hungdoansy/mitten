import Link from "next/link"

import { AUDIT_ACTIONS, type AuditList, DEFAULT_PAGE_SIZE } from "@mitten/wire"

import { BotError } from "@/components/bot-error"
import { NotAuthorized } from "@/components/not-authorized"
import { EmptyState } from "@/components/states"
import { Badge, Card, PageHeader, Pager, Table, Td, buttonClass, inputClass, linkClass } from "@/components/ui"
import { requireAdminPage } from "@/lib/auth/guards"
import { botGet } from "@/lib/bot-api"
import { formatDateTime, plural, timeAgo } from "@/lib/format"

export const metadata = { title: "Audit log" }

export const dynamic = "force-dynamic"

/** How each action reads in the log. Unknown names show as stored. */
const ACTION_NAMES: Record<string, string> = AUDIT_ACTIONS

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const auth = await requireAdminPage()
  if (!auth.ok) return <NotAuthorized reason={auth.reason} />

  const params = await searchParams
  const action = typeof params.action === "string" && Object.hasOwn(ACTION_NAMES, params.action) ? params.action : null
  const actor = typeof params.actor === "string" && params.actor.trim() ? params.actor.trim() : null
  const outcome = params.outcome === "ok" || params.outcome === "failed" ? params.outcome : null
  const result = await botGet<AuditList>(auth.session, "/audit", params)
  if (!result.ok) return <BotError error={result.error} />
  const { total, page, size, rows: entries, actors } = result.data
  const now = Date.now()
  const filtered = Boolean(action || actor || outcome)

  const pageHref = (target: number, targetSize = size) => {
    const qs = new URLSearchParams()
    if (action) qs.set("action", action)
    if (actor) qs.set("actor", actor)
    if (outcome) qs.set("outcome", outcome)
    if (targetSize !== DEFAULT_PAGE_SIZE) qs.set("size", String(targetSize))
    if (target > 1) qs.set("page", String(target))
    const s = qs.toString()
    return s ? `/audit?${s}` : "/audit"
  }

  return (
    <>
      <PageHeader
        title="Audit log"
        description="Every change made from this console: who made it, to what, and what the bot answered."
      />

      <form method="get" action="/audit" className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted">Action</span>
          <select name="action" defaultValue={action ?? ""} className={inputClass}>
            <option value="">Any</option>
            {Object.entries(ACTION_NAMES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex max-w-64 flex-col gap-1">
          <span className="text-xs font-medium text-muted">Admin</span>
          <select name="actor" defaultValue={actor ?? ""} className={inputClass}>
            <option value="">Anyone</option>
            {actors.map((actorEmail) => (
              <option key={actorEmail} value={actorEmail}>
                {actorEmail}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted">Outcome</span>
          <select name="outcome" defaultValue={outcome ?? ""} className={inputClass}>
            <option value="">Any</option>
            <option value="ok">Done</option>
            <option value="failed">Failed</option>
          </select>
        </label>
        {size !== DEFAULT_PAGE_SIZE && <input type="hidden" name="size" value={size} />}
        <button type="submit" className={buttonClass.primary}>
          Filter
        </button>
        {filtered && (
          <Link href="/audit" className="py-2 text-sm text-muted hover:text-fg">
            Clear
          </Link>
        )}
      </form>

      {total === 0 ? (
        <EmptyState>
          {filtered ? (
            <>
              No entries match.{" "}
              <Link href="/audit" className={linkClass}>
                Clear the filter
              </Link>
              .
            </>
          ) : (
            "No admin actions yet. Stopping a tracking, unlinking an account or retrying a job records a line here."
          )}
        </EmptyState>
      ) : (
        <Card title={plural(total, "entry", "entries")} flush>
          <Table head={["When", "Admin", "Action", "Outcome"]}>
            {entries.map((entry) => (
              <tr key={entry.id}>
                <Td className="text-xs whitespace-nowrap text-muted">
                  <span title={formatDateTime(entry.createdAt)}>{timeAgo(entry.createdAt, now)}</span>
                </Td>
                <Td className="text-sm">{entry.actorEmail}</Td>
                <Td>
                  <p className="text-sm font-medium">{ACTION_NAMES[entry.action] ?? entry.action}</p>
                  <p className="font-mono text-xs text-faint">{entry.target}</p>
                </Td>
                <Td>
                  <span className="flex items-start gap-2">
                    <Badge tone={entry.ok ? "ok" : "bad"}>{entry.ok ? "Done" : "Failed"}</Badge>
                    <span className="text-xs text-muted">{entry.message}</span>
                  </span>
                </Td>
              </tr>
            ))}
          </Table>
          <Pager page={page} total={total} pageSize={size} href={pageHref} />
        </Card>
      )}
    </>
  )
}

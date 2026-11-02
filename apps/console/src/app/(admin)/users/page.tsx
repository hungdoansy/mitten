import Link from "next/link"

import {
  DEFAULT_PAGE_SIZE,
  type UserList,
  parseFlag,
  parseOnOffFilter,
  parseQuery,
  parseUserKindFilter,
} from "@mitten/wire"

import { BotError } from "@/components/bot-error"
import { NotAuthorized } from "@/components/not-authorized"
import { EmptyState } from "@/components/states"
import {
  Badge,
  Card,
  ExternalLink,
  PageHeader,
  Pager,
  Table,
  Td,
  buttonClass,
  inputClass,
  linkClass,
} from "@/components/ui"
import { requireAdminPage } from "@/lib/auth/guards"
import { botGet } from "@/lib/bot-api"
import { formatDateTime, gitProfileUrl, plural, timeAgo } from "@/lib/format"

import { KIND_LABELS, trackingLabel } from "./labels"

export const metadata = { title: "Users" }

export const dynamic = "force-dynamic"

const PROVIDERS = { GITHUB: "GitHub", GITLAB: "GitLab" } as const

/**
 * Everyone who has used mitten or tried to, and whether they can track PRs. People refused most
 * recently come first, so a guest waiting to be let in is at the top.
 */
export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const auth = await requireAdminPage()
  if (!auth.ok) return <NotAuthorized reason={auth.reason} />

  const params = await searchParams
  const kind = parseUserKindFilter(params.kind)
  const tracking = parseOnOffFilter(params.tracking)
  const refused = parseFlag(params.refused)
  const query = parseQuery(params.q)

  const header = (
    <PageHeader
      title="Users"
      description="Everyone who has used mitten, or tried to. Open someone to see what they did and to turn tracking on or off for them."
    />
  )
  const result = await botGet<UserList>(auth.session, "/users", params)
  if (!result.ok) {
    return (
      <>
        {header}
        <BotError error={result.error} />
      </>
    )
  }
  const { total, page, size, rows, defaults } = result.data
  const now = Date.now()
  const filtered = Boolean(kind || tracking !== null || refused || query)

  const pageHref = (target: number, targetSize = size) => {
    const qs = new URLSearchParams()
    if (kind) qs.set("kind", kind)
    if (tracking !== null) qs.set("tracking", tracking ? "on" : "off")
    if (refused) qs.set("refused", "1")
    if (query) qs.set("q", query)
    if (targetSize !== DEFAULT_PAGE_SIZE) qs.set("size", String(targetSize))
    if (target > 1) qs.set("page", String(target))
    const s = qs.toString()
    return s ? `/users?${s}` : "/users"
  }
  const onOff = (value: boolean) => (value ? "on" : "off")

  return (
    <>
      {header}

      <p className="-mt-3 text-sm text-muted">
        Tracking is {onOff(defaults.MEMBER)} for full members, {onOff(defaults.GUEST)} for guests and{" "}
        {onOff(defaults.EXTERNAL)} for people from other organizations, unless you switch someone.{" "}
        <Link href="/settings" className={linkClass}>
          Change the defaults in Settings
        </Link>
        .
      </p>

      <form method="get" action="/users" className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-56 flex-col gap-1">
          <span className="text-xs font-medium text-muted">Search</span>
          <input type="search" name="q" defaultValue={query ?? ""} placeholder="Slack name" className={inputClass} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted">Kind</span>
          <select name="kind" defaultValue={kind ?? ""} className={inputClass}>
            <option value="">Any</option>
            <option value="MEMBER">Members</option>
            <option value="GUEST">Guests</option>
            <option value="EXTERNAL">Other organizations</option>
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted">Tracking</span>
          <select name="tracking" defaultValue={tracking === null ? "" : onOff(tracking)} className={inputClass}>
            <option value="">Any</option>
            <option value="on">On</option>
            <option value="off">Off</option>
          </select>
        </label>
        <label className="flex items-center gap-2 py-2 text-sm text-muted">
          <input
            type="checkbox"
            name="refused"
            value="1"
            defaultChecked={refused}
            className="size-4 accent-[var(--red)]"
          />
          Refused
        </label>
        {size !== DEFAULT_PAGE_SIZE && <input type="hidden" name="size" value={size} />}
        <button type="submit" className={buttonClass.primary}>
          Filter
        </button>
        {filtered && (
          <Link href="/users" className="py-2 text-sm text-muted hover:text-fg">
            Clear
          </Link>
        )}
      </form>

      {total === 0 ? (
        <EmptyState>
          {filtered ? (
            <>
              Nobody matches.{" "}
              <Link href="/users" className={linkClass}>
                Clear the filter
              </Link>
              .
            </>
          ) : (
            <>
              Nobody has used mitten yet. People appear here the first time they track a PR, run a command or link an
              account.
            </>
          )}
        </EmptyState>
      ) : (
        <Card title={plural(total, "person", "people")} flush>
          <Table head={["Person", "Kind", "Tracking", "Linked accounts", "PRs tracking", "Last activity"]}>
            {rows.map((row) => (
              <tr key={row.id}>
                <Td>
                  <Link href={`/users/${row.id}`} className="flex items-center gap-2.5 hover:underline">
                    {row.avatarUrl ? (
                      // A Slack CDN avatar; next/image would need the host allowlisted for a 24px icon.
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={row.avatarUrl} alt="" className="size-6 rounded-md" />
                    ) : (
                      <span className="size-6 rounded-md bg-sunken" />
                    )}
                    <span className="font-medium">{row.name ?? row.id}</span>
                  </Link>
                  {row.refusedAt && (
                    <p className="mt-0.5 text-xs text-warn" title={formatDateTime(row.refusedAt)}>
                      Refused {timeAgo(row.refusedAt, now)}
                    </p>
                  )}
                </Td>
                <Td>
                  <Badge tone={row.kind === "MEMBER" ? "neutral" : "info"}>{KIND_LABELS[row.kind]}</Badge>
                </Td>
                <Td>
                  <Badge tone={row.tracking.mayTrack ? "ok" : "neutral"}>{trackingLabel(row.tracking, row.kind)}</Badge>
                </Td>
                <Td className="text-xs">
                  {row.accounts.length === 0 ? (
                    <span className="text-faint">None</span>
                  ) : (
                    row.accounts.map((account) => (
                      <span key={account.provider} className="mr-2 inline-flex items-center gap-1">
                        <span className="text-faint">{PROVIDERS[account.provider]}</span>
                        <ExternalLink href={gitProfileUrl(account.host, account.username)}>
                          <span className="font-mono">{account.username}</span>
                        </ExternalLink>
                      </span>
                    ))
                  )}
                </Td>
                <Td className="tabular-nums">
                  {row.trackingNow > 0 ? (
                    <Link href={`/threads?startedBy=${row.id}&status=TRACKING`} className={linkClass}>
                      {row.trackingNow}
                    </Link>
                  ) : (
                    <span className="text-faint">0</span>
                  )}
                </Td>
                <Td className="text-xs text-muted">
                  <span title={formatDateTime(row.lastActiveAt)}>{timeAgo(row.lastActiveAt, now)}</span>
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

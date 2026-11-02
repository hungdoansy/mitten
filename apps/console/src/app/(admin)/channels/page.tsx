import Link from "next/link"

import {
  type ChannelList,
  type ChannelRow,
  DEFAULT_PAGE_SIZE,
  parseChannelStatusFilter,
  parseFlag,
  parseQuery,
} from "@mitten/wire"

import { ActionButton } from "@/components/action-button"
import { BotError } from "@/components/bot-error"
import { NotAuthorized } from "@/components/not-authorized"
import { RecentSwitchProvider, SwitchCallout, SwitchHighlight } from "@/components/recent-switch"
import { Icon } from "@/components/icons"
import { EmptyState } from "@/components/states"
import { Badge, Card, PageHeader, Pager, Table, Td, buttonClass, inputClass, linkClass } from "@/components/ui"
import { requireAdminPage } from "@/lib/auth/guards"
import { botGet } from "@/lib/bot-api"
import { formatDateTime, plural, timeAgo } from "@/lib/format"

import { setChannel } from "../actions"

export const metadata = { title: "Channels" }

export const dynamic = "force-dynamic"

const label = (row: ChannelRow) => (row.name ? `#${row.name}` : row.id)

function turnOffText(row: ChannelRow): string {
  const prs = row.tracking ? `${plural(row.tracking, "tracked PR")} there stop posting` : "Nothing posts there"
  return `Turn off mitten in ${label(row)}? ${prs} until you turn it back on. People who try to track there are told it's off.`
}

function turnOnText(row: ChannelRow): string | undefined {
  if (!row.isShared) return undefined
  return `${label(row)} is shared with another organization. Its members will see every post in tracked PR threads, including from private repositories. Turn mitten on there?`
}

/**
 * Every channel mitten is or was in, and whether it works there. A channel that starts off waits
 * here for an admin; turning one off drops its posts, the same way pause does, until it is on again.
 */
export default async function ChannelsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const auth = await requireAdminPage()
  if (!auth.ok) return <NotAuthorized reason={auth.reason} />

  const params = await searchParams
  const status = parseChannelStatusFilter(params.status)
  const shared = parseFlag(params.shared)
  const query = parseQuery(params.q)

  const header = (
    <PageHeader
      title="Channels"
      description="Where mitten works. Turn it off in a channel to stop everything it posts there; turn on a channel that is waiting for you."
    />
  )
  const result = await botGet<ChannelList>(auth.session, "/channels", params)
  if (!result.ok) {
    return (
      <>
        {header}
        <BotError error={result.error} />
      </>
    )
  }
  const { total, page, size, rows, newChannelsOn, sharedChannelsOn } = result.data
  const now = Date.now()
  const filtered = Boolean(status || shared || query)

  const pageHref = (target: number, targetSize = size) => {
    const qs = new URLSearchParams()
    if (status) qs.set("status", status)
    if (shared) qs.set("shared", "1")
    if (query) qs.set("q", query)
    if (targetSize !== DEFAULT_PAGE_SIZE) qs.set("size", String(targetSize))
    if (target > 1) qs.set("page", String(target))
    const s = qs.toString()
    return s ? `/channels?${s}` : "/channels"
  }

  return (
    <RecentSwitchProvider>
      {header}

      <p className="-mt-3 text-sm text-muted">
        New channels start {newChannelsOn ? "on" : "off"}; channels shared with other organizations start{" "}
        {sharedChannelsOn ? "on" : "off"}.{" "}
        <Link href="/settings" className={linkClass}>
          Change this in Settings
        </Link>
        .
      </p>

      <form method="get" action="/channels" className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-56 flex-col gap-1">
          <span className="text-xs font-medium text-muted">Search</span>
          <input type="search" name="q" defaultValue={query ?? ""} placeholder="Channel name" className={inputClass} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted">mitten</span>
          <select name="status" defaultValue={status ?? ""} className={inputClass}>
            <option value="">Any</option>
            <option value="waiting">Waiting for an admin</option>
            <option value="on">On</option>
            <option value="off">Off</option>
          </select>
        </label>
        <label className="flex items-center gap-2 py-2 text-sm text-muted">
          <input
            type="checkbox"
            name="shared"
            value="1"
            defaultChecked={shared}
            className="size-4 accent-[var(--red)]"
          />
          Shared with other organizations
        </label>
        {size !== DEFAULT_PAGE_SIZE && <input type="hidden" name="size" value={size} />}
        <button type="submit" className={buttonClass.primary}>
          Filter
        </button>
        {filtered && (
          <Link href="/channels" className="py-2 text-sm text-muted hover:text-fg">
            Clear
          </Link>
        )}
      </form>

      <SwitchCallout />

      {total === 0 ? (
        <EmptyState>
          {filtered ? (
            <>
              No channels match.{" "}
              <Link href="/channels" className={linkClass}>
                Clear the filter
              </Link>
              .
            </>
          ) : (
            <>No channels yet. They appear here when someone invites mitten to one in Slack.</>
          )}
        </EmptyState>
      ) : (
        <Card title={plural(total, "channel")} flush>
          <Table head={["Channel", "mitten", "Tracked PRs", "Last activity", ""]}>
            {rows.map((row) => (
              <tr key={row.id} className={row.memberOfChannel ? "" : "opacity-60"}>
                <Td>
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 font-medium">
                      <Icon name={row.isPrivate ? "lock" : "channels"} className="size-3.5 text-muted" />
                      <span className="sr-only">{row.isPrivate ? "Private channel" : "Public channel"}</span>
                      {row.name ?? row.id}
                    </span>
                    {row.isPrivate && <Badge tone="neutral">Private</Badge>}
                    {row.isShared && <Badge tone="warn">Shared</Badge>}
                  </span>
                  {!row.memberOfChannel && <p className="mt-0.5 text-xs text-faint">mitten is not in this channel</p>}
                </Td>
                <Td>
                  <SwitchHighlight id={row.id}>
                    {row.waiting ? (
                      <Badge tone="warn">Waiting for an admin</Badge>
                    ) : row.enabled ? (
                      <Badge tone="ok">On</Badge>
                    ) : (
                      <Badge tone="neutral">Off</Badge>
                    )}
                  </SwitchHighlight>
                  {row.enabledByEmail && !row.waiting && (
                    <p className="mt-0.5 text-xs text-faint">Set by {row.enabledByEmail}</p>
                  )}
                </Td>
                <Td className="tabular-nums">
                  {row.tracking > 0 ? (
                    <Link href={`/threads?channel=${row.id}&status=TRACKING`} className={linkClass}>
                      {row.tracking}
                    </Link>
                  ) : (
                    <span className="text-faint">0</span>
                  )}
                </Td>
                <Td className="text-xs text-muted">
                  {row.lastActivityAt ? (
                    <span title={formatDateTime(row.lastActivityAt)}>{timeAgo(row.lastActivityAt, now)}</span>
                  ) : (
                    <span className="text-faint">None yet</span>
                  )}
                </Td>
                <Td className="text-right">
                  {row.memberOfChannel &&
                    (row.enabled ? (
                      <ActionButton
                        action={setChannel.bind(null, row.id, false)}
                        label="Turn off"
                        variant="danger"
                        confirm={turnOffText(row)}
                        announces={row.id}
                      />
                    ) : (
                      <ActionButton
                        action={setChannel.bind(null, row.id, true)}
                        label="Turn on"
                        variant={row.waiting ? "primary" : "secondary"}
                        confirm={turnOnText(row)}
                        announces={row.id}
                      />
                    ))}
                </Td>
              </tr>
            ))}
          </Table>
          <Pager page={page} total={total} pageSize={size} href={pageHref} />
        </Card>
      )}
    </RecentSwitchProvider>
  )
}

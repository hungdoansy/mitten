import Link from "next/link"

import { PROVIDERS, TRACKING_STATUSES } from "@mitten/wire"

import { buttonClass, inputClass } from "@/components/ui"

/**
 * Search, provider, channel, status, quiet and merged-or-closed filters.
 *
 * A plain GET form, not a client component: submitting navigates to `/threads?q=…`,
 * which the server component already reads. That keeps the filter state in the URL —
 * shareable, bookmarkable, and correct on a back navigation — and ships no JavaScript
 * for a screen whose entire job is reading.
 *
 * `auth-public:` does not apply here — this file is not a page, route handler, or
 * server action, and the page that renders it calls `requireAdminPage`.
 */
export function ThreadFilters({
  q,
  provider,
  channel,
  channels,
  status,
  quiet,
  stale,
  startedBy,
  quietDays,
  size,
}: {
  q: string
  provider: string
  channel: string
  channels: { id: string; name: string | null }[]
  status: string
  quiet: boolean
  stale: boolean
  /** Only the PRs one person started, from their Users page; kept across a new filter. */
  startedBy: string | null
  quietDays: number
  /** A non-default page size, kept across a new filter. */
  size: number | null
}) {
  const filtered = q || provider || channel || status || quiet || stale || startedBy
  return (
    <form method="get" action="/threads" className="flex flex-wrap items-end gap-3">
      <label className="flex min-w-64 flex-1 flex-col gap-1">
        <span className="text-xs font-medium text-muted">Search</span>
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Repo, PR link or #, channel, person"
          className={inputClass}
        />
      </label>

      <label className="flex flex-col gap-1">
        <span className="text-xs font-medium text-muted">Provider</span>
        <select name="provider" defaultValue={provider} className={inputClass}>
          <option value="">Any</option>
          {Object.values(PROVIDERS).map(({ column, name }) => (
            <option key={column} value={column}>
              {name}
            </option>
          ))}
        </select>
      </label>

      <label className="flex max-w-56 flex-col gap-1">
        <span className="text-xs font-medium text-muted">Channel</span>
        <select name="channel" defaultValue={channel} className={inputClass}>
          <option value="">Any</option>
          {channels.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name ? `#${option.name}` : option.id}
            </option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1">
        <span className="text-xs font-medium text-muted">Status</span>
        <select name="status" defaultValue={status} className={inputClass}>
          <option value="">Any</option>
          {TRACKING_STATUSES.map((value) => (
            <option key={value} value={value}>
              {value.charAt(0) + value.slice(1).toLowerCase()}
            </option>
          ))}
        </select>
      </label>

      <label className="flex items-center gap-2 py-2 text-sm text-muted">
        <input type="checkbox" name="quiet" value="1" defaultChecked={quiet} className="size-4 accent-[var(--red)]" />
        Quiet {quietDays}+ days
      </label>

      <label className="flex items-center gap-2 py-2 text-sm text-muted">
        <input type="checkbox" name="stale" value="1" defaultChecked={stale} className="size-4 accent-[var(--red)]" />
        PR merged or closed
      </label>

      {size && <input type="hidden" name="size" value={size} />}
      {startedBy && (
        <span className="flex items-center gap-2 py-2 text-sm text-muted">
          <input type="hidden" name="startedBy" value={startedBy} />
          Started by{" "}
          <Link href={`/users/${startedBy}`} className="text-fg underline-offset-2 hover:underline">
            one person
          </Link>
        </span>
      )}

      <button type="submit" className={buttonClass.primary}>
        Filter
      </button>

      {filtered && (
        <Link href="/threads" className="py-2 text-sm text-muted hover:text-fg">
          Clear
        </Link>
      )}
    </form>
  )
}

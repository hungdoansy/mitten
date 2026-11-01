import { Icon } from "./icons"

/**
 * The empty and degraded states every console screen shares.
 *
 * One pair rather than four hand-rolled variants: these are the states nobody sees
 * while developing against a populated database, so the ones written inline drift
 * apart — different padding, different tone, and eventually one screen that renders
 * a blank region instead of saying anything.
 */

/**
 * Nothing to show, and what would put something here.
 *
 * Always takes an action, not just a noun. "No repositories" tells a reader the query
 * returned nothing; "post a PR link in a channel mitten is in" tells them the one
 * thing that changes it — and on these screens the answer is usually a Slack command,
 * which is not guessable from the console.
 */
export function EmptyState({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-line-strong px-6 py-8 text-center text-sm text-muted">
      {children}
    </div>
  )
}

/**
 * A panel whose own data could not be loaded, rendered in place of that panel only.
 *
 * Amber rather than red, and never a thrown error: the surrounding page is still
 * correct and worth reading. A Slack outage should cost the scopes panel, not the
 * counts beside it.
 */
export function InlineError({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div role="status" className="flex gap-3 rounded-xl border border-warn/30 bg-warn-soft p-4">
      <Icon name="alert" className="mt-0.5 size-4 shrink-0 text-warn" />
      <div>
        <h2 className="text-sm font-semibold">{title}</h2>
        <div className="mt-1 text-sm text-muted">{children}</div>
      </div>
    </div>
  )
}

/**
 * A one-line degraded notice for a page that rendered fine but is showing worse data
 * than it wanted — ids where it meant to show names.
 */
export function DegradedNotice({ children }: { children: React.ReactNode }) {
  return (
    <p role="status" className="flex items-center gap-2 text-sm text-warn">
      <Icon name="alert" className="size-4 shrink-0" />
      {children}
    </p>
  )
}

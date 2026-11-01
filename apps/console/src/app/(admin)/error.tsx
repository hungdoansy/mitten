"use client"

/**
 * The error boundary for every admin screen. Every one of them reads Postgres in a
 * server component, so a database outage is the failure most likely to be seen here.
 *
 * **It covers client-side navigation, not the initial page load.** Measured, not
 * assumed: with Postgres stopped, clicking through to `/threads` from an
 * already-loaded console renders this component; requesting `/threads` directly
 * returns Next's own 500 page and this never runs. That holds in both `next dev` and
 * a production `next start`, and moving the file to `app/error.tsx` does not change
 * it. So this improves the common case — an admin already in the console when the
 * database blips, who gets a retry button instead of a dead end — and the cold-load
 * case still falls back to Next's 500. Do not delete it as unreachable on the
 * evidence of one hard refresh.
 *
 * Two Next 16 details it depends on:
 *
 * - The recovery prop is `retry`, not `reset`. `reset` still exists and re-renders
 *   the boundary's children *without* re-fetching, which for a page whose entire
 *   content is a database read would clear the error and immediately reproduce it.
 *   `retry` re-fetches — verified to recover the real page once Postgres was back.
 * - This boundary does **not** wrap `(admin)/layout.tsx`, its sibling. That is fine:
 *   the layout only calls `requireAdminPage`, which reads a cookie and the committed
 *   allowlist and touches no database, so it has nothing to throw.
 *
 * `error.digest` is the only detail shown. Next deliberately replaces a server
 * component's error message with a generic one before it reaches the browser, so the
 * message here would say nothing useful; the digest is what matches the server log.
 */
export default function AdminError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <section className="flex max-w-xl flex-col gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">This page could not be loaded</h1>
      <p className="text-sm text-muted">
        The console could not read the data for this screen. That usually means Postgres is unreachable — the bot will
        be failing too, so check its health before retrying.
      </p>

      {error.digest && (
        <p className="text-xs text-faint">
          Reference <code className="font-mono">{error.digest}</code> — matches the server log entry.
        </p>
      )}

      <button
        type="button"
        onClick={() => retry()}
        className="mt-2 inline-flex w-fit items-center rounded-lg bg-fg px-3.5 py-2 text-sm font-medium text-bg hover:opacity-90"
      >
        Try again
      </button>
    </section>
  )
}

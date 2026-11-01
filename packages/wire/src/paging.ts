/**
 * Paging for the console's lists. Pure and dependency-free: the bot clamps with it, and the pager's client-side
 * size picker imports it too.
 */

/** Rows per page an admin can pick; the first is the default. */
export const PAGE_SIZES = [10, 25, 50, 100] as const

export const DEFAULT_PAGE_SIZE = PAGE_SIZES[0]

/** `?size=` narrowed to one of `PAGE_SIZES`; anything else is the default. */
export function parsePageSize(raw: string | string[] | undefined): number {
  const n = typeof raw === "string" ? Number(raw) : Number.NaN
  return (PAGE_SIZES as readonly number[]).includes(n) ? n : DEFAULT_PAGE_SIZE
}

/**
 * The page buttons to show: always the first and last, the current page with one either side,
 * and a gap wherever pages are skipped. `1 … 4 5 6 … 20`; a short list shows every page.
 */
export function pageWindow(page: number, lastPage: number): (number | "gap")[] {
  const shown = new Set([1, lastPage, page - 1, page, page + 1].filter((n) => n >= 1 && n <= lastPage))
  // A gap of one page is that page, not an ellipsis.
  if (shown.has(3)) shown.add(2)
  if (shown.has(lastPage - 2)) shown.add(lastPage - 1)
  const pages = [...shown].sort((a, b) => a - b)
  return pages.flatMap((n, i) => (i > 0 && n - (pages[i - 1] ?? n) > 1 ? ["gap" as const, n] : [n]))
}

/**
 * The deepest page served. A larger `?page=` would make Postgres walk an OFFSET of
 * hundreds of millions of rows, or overflow a safe integer, for a page that is empty anyway.
 */
export const MAX_PAGE = 10_000

/** `?page=` is 1-based for the reader; anything unparseable is page 1, anything deeper is MAX_PAGE. */
export function parsePage(raw: string | string[] | undefined): number {
  if (typeof raw !== "string") return 1
  const n = Number.parseInt(raw, 10)
  if (!Number.isFinite(n) || n < 1) return 1
  return Math.min(n, MAX_PAGE)
}

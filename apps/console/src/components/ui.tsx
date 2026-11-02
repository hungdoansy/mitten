import Link from "next/link"

import { PAGE_SIZES, pageWindow } from "@mitten/wire"

import { Icon, type IconName } from "./icons"
import { PageSizeSelect } from "./page-size-select"

/**
 * The console's building blocks. Server components only; the interactive pieces live in
 * `action-button.tsx` and `copy-button.tsx`.
 */

export const linkClass = "text-red-ink underline-offset-2 hover:underline"

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string
  description?: React.ReactNode
  actions?: React.ReactNode
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}

export function Card({
  title,
  description,
  actions,
  children,
  className = "",
  flush = false,
}: {
  title?: React.ReactNode
  description?: React.ReactNode
  actions?: React.ReactNode
  children: React.ReactNode
  className?: string
  /** No body padding, for a table that runs edge to edge. */
  flush?: boolean
}) {
  return (
    <section className={`overflow-hidden rounded-xl border border-line bg-raised ${className}`}>
      {(title || actions) && (
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="min-w-0">
            {title && <h2 className="text-sm font-semibold">{title}</h2>}
            {description && <p className="mt-0.5 text-xs text-muted">{description}</p>}
          </div>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={flush ? "" : "p-5"}>{children}</div>
    </section>
  )
}

export type Tone = "ok" | "warn" | "bad" | "info" | "neutral"

const TONE_TEXT: Record<Tone, string> = {
  ok: "bg-ok-soft text-ok",
  warn: "bg-warn-soft text-warn",
  bad: "bg-red-soft text-red-ink",
  info: "bg-info-soft text-info",
  neutral: "bg-sunken text-muted",
}

const TONE_DOT: Record<Tone, string> = {
  ok: "bg-ok",
  warn: "bg-warn",
  bad: "bg-red",
  info: "bg-info",
  neutral: "bg-faint",
}

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: React.ReactNode }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${TONE_TEXT[tone]}`}
    >
      <span aria-hidden="true" className={`size-1.5 rounded-full ${TONE_DOT[tone]}`} />
      {children}
    </span>
  )
}

export function StatCard({
  label,
  value,
  hint,
  tone,
  href,
}: {
  label: string
  value: React.ReactNode
  hint?: React.ReactNode
  tone?: Tone
  href?: string
}) {
  const body = (
    <>
      <dt className="flex items-center gap-2 text-xs font-medium text-muted">
        {tone && <span aria-hidden="true" className={`size-1.5 rounded-full ${TONE_DOT[tone]}`} />}
        {label}
      </dt>
      <dd className="mt-2 text-3xl font-semibold tracking-tight tabular-nums">{value}</dd>
      {hint && <dd className="mt-1 text-xs text-faint">{hint}</dd>}
    </>
  )
  const box = "block rounded-xl border border-line bg-raised p-4"
  return href ? (
    <Link href={href} className={`${box} transition-colors hover:border-line-strong`}>
      <dl>{body}</dl>
    </Link>
  ) : (
    <dl className={box}>{body}</dl>
  )
}

/** A table whose header and cells share one set of paddings. Wrap rows in `<Tr>`. */
export function Table({ head, children }: { head: React.ReactNode[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-line text-[11px] font-medium tracking-wide text-faint uppercase">
            {head.map((cell, i) => (
              <th key={i} scope="col" className="px-5 py-2.5 font-medium whitespace-nowrap">
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
    </div>
  )
}

export function Td({ children, className = "" }: { children?: React.ReactNode; className?: string }) {
  return <td className={`px-5 py-3 align-middle ${className}`}>{children}</td>
}

export function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={`inline-flex items-center gap-1 ${linkClass}`}>
      {children}
      <Icon name="arrowUpRight" className="size-3" />
    </a>
  )
}

/**
 * Which rows are shown, how many per page, and a button per page (`1 … 4 5 6 … 20`) between
 * previous and next. Shown on a single page too, so the count is always there and the controls do
 * not appear out of nowhere when the list grows.
 */
export function Pager({
  page,
  total,
  pageSize,
  href,
}: {
  page: number
  total: number
  pageSize: number
  /** A page at a size; the size picker links to page 1 at each size. */
  href: (page: number, size: number) => string
}) {
  const lastPage = Math.max(1, Math.ceil(total / pageSize))
  const first = Math.min(total, (page - 1) * pageSize + 1)
  const last = Math.min(total, page * pageSize)
  const cell =
    "inline-flex h-8 min-w-8 items-center justify-center rounded-lg px-2 text-sm tabular-nums transition-colors"
  const live = `${cell} text-muted hover:bg-sunken hover:text-fg`
  const dead = `${cell} cursor-default text-faint opacity-40`
  const step = (target: number, label: string, icon: IconName) =>
    target >= 1 && target <= lastPage ? (
      <Link href={href(target, pageSize)} aria-label={label} title={label} className={live}>
        <Icon name={icon} className="size-4" />
      </Link>
    ) : (
      <span aria-disabled="true" aria-label={label} className={dead}>
        <Icon name={icon} className="size-4" />
      </span>
    )
  return (
    <nav
      aria-label="Pages"
      className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3"
    >
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-faint tabular-nums">
        <span>
          {first}–{last} of {total}
        </span>
        <PageSizeSelect size={pageSize} options={PAGE_SIZES.map((size) => ({ size, href: href(1, size) }))} />
      </span>
      <span className="flex items-center gap-0.5">
        {step(page - 1, "Previous page", "arrowLeft")}
        {pageWindow(page, lastPage).map((target, i) =>
          target === "gap" ? (
            <span key={`gap-${i}`} aria-hidden="true" className={`${cell} text-faint`}>
              …
            </span>
          ) : target === page ? (
            <span key={target} aria-current="page" className={`${cell} bg-fg font-medium text-bg`}>
              {target}
            </span>
          ) : (
            <Link key={target} href={href(target, pageSize)} aria-label={`Page ${target}`} className={live}>
              {target}
            </Link>
          )
        )}
        {step(page + 1, "Next page", "arrowRight")}
      </span>
    </nav>
  )
}

export const inputClass =
  "rounded-lg border border-line bg-raised px-3 py-2 text-sm text-fg placeholder:text-faint focus:border-line-strong focus:outline-none"

export const buttonClass = {
  primary:
    "inline-flex items-center justify-center gap-1.5 rounded-lg bg-fg px-3.5 py-2 text-sm font-medium text-bg transition-opacity hover:opacity-90 disabled:opacity-50",
  secondary:
    "inline-flex items-center justify-center gap-1.5 rounded-lg border border-line bg-raised px-3 py-1.5 text-sm text-fg transition-colors hover:border-line-strong disabled:opacity-50",
  danger:
    "inline-flex items-center justify-center gap-1.5 rounded-lg border border-red/40 bg-red-soft px-3 py-1.5 text-sm text-red-ink transition-colors hover:border-red disabled:opacity-50",
}

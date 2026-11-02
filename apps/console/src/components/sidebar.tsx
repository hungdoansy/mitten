"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { useEffect, useState } from "react"

import { Icon, type IconName } from "./icons"
import { LogoMark } from "./logo-mark"
import { ThemeToggle } from "./theme-toggle"

const NAV: { href: string; label: string; icon: IconName }[] = [
  { href: "/", label: "Overview", icon: "overview" },
  { href: "/health", label: "Health", icon: "health" },
  { href: "/threads", label: "Pull requests", icon: "pulls" },
  { href: "/channels", label: "Channels", icon: "channels" },
  { href: "/users", label: "Users", icon: "users" },
  { href: "/accounts", label: "Linked accounts", icon: "accounts" },
  { href: "/usage", label: "Usage", icon: "usage" },
  { href: "/audit", label: "Audit log", icon: "audit" },
  { href: "/settings", label: "Settings", icon: "settings" },
  { href: "/setup", label: "Setup", icon: "setup" },
]

function isActive(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`)
}

/**
 * The console's navigation. A fixed rail from `lg` up; below that, a top bar whose menu button
 * opens the same rail as a drawer. The active page carries a short solid red bar at the rail's
 * edge.
 */
export type BotState = "running" | "paused" | "unreachable"

/** What waits for an admin: channels to turn on, refused people with no switch yet. */
export interface Waiting {
  channels: number
  people: number
}

export function Sidebar({
  email,
  failedJobs,
  bot,
  waiting,
}: {
  email: string
  failedJobs: number
  bot: BotState
  waiting: Waiting
}) {
  const pathname = usePathname()
  const [open, setOpen] = useState(false)

  // A navigation closes the drawer.
  useEffect(() => setOpen(false), [pathname])

  // A function, not one element: the rail renders twice (fixed and in the drawer), and each
  // logo needs its own gradient ids or the copy in the hidden rail blanks out the other.
  const rail = (place: string) => (
    <div className="flex h-full flex-col gap-6 px-3 py-5">
      <Link href="/" className="flex items-center gap-2.5 px-2">
        <LogoMark id={`${place}-mark`} size={28} />
        <span className="flex flex-col leading-tight">
          <span className="text-sm font-semibold tracking-tight">mitten</span>
          <span className="text-[11px] text-faint">admin console</span>
        </span>
      </Link>

      <nav aria-label="Console" className="flex flex-col gap-0.5">
        {NAV.map((item) => {
          const active = isActive(pathname, item.href)
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className="group relative flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm text-muted transition-colors hover:bg-sunken hover:text-fg aria-[current=page]:bg-red-soft aria-[current=page]:font-medium aria-[current=page]:text-fg"
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute top-1.5 bottom-1.5 -left-3 w-[3px] rounded-r-full bg-red"
                />
              )}
              <Icon name={item.icon} className="size-4 shrink-0 text-faint group-aria-[current=page]:text-red-ink" />
              <span className="flex-1">{item.label}</span>
              {item.href === "/health" && bot !== "running" && (
                <span
                  className={`rounded-full px-1.5 py-px text-[10px] font-semibold ${
                    bot === "paused" ? "bg-warn-soft text-warn" : "bg-red text-white"
                  }`}
                >
                  {bot === "paused" ? "Paused" : "Down"}
                </span>
              )}
              {((item.href === "/channels" && waiting.channels > 0) ||
                (item.href === "/users" && waiting.people > 0)) && (
                <span
                  title={
                    item.href === "/channels" ? "Channels waiting for an admin" : "People refused, with no switch yet"
                  }
                  className="rounded-full bg-warn-soft px-1.5 py-px text-[10px] font-semibold text-warn tabular-nums"
                >
                  {item.href === "/channels" ? waiting.channels : waiting.people}
                </span>
              )}
              {item.href === "/health" && bot === "running" && failedJobs > 0 && (
                <span className="rounded-full bg-red px-1.5 py-px text-[10px] font-semibold text-white tabular-nums">
                  {failedJobs}
                </span>
              )}
            </Link>
          )
        })}
      </nav>

      <div className="mt-auto flex flex-col gap-3">
        <ThemeToggle />
        <div className="flex items-center gap-2 rounded-lg border border-line px-2.5 py-2">
          <span className="min-w-0 flex-1 truncate text-xs text-muted" title={email}>
            {email}
          </span>
          <form method="post" action="/api/auth/sign-out">
            <button
              type="submit"
              title="Sign out"
              aria-label="Sign out"
              className="flex text-faint transition-colors hover:text-red-ink"
            >
              <Icon name="signOut" className="size-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  )

  return (
    <>
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-raised/90 px-4 py-3 backdrop-blur lg:hidden">
        <Link href="/" className="flex items-center gap-2">
          <LogoMark id="topbar-mark" size={24} />
          <span className="text-sm font-semibold">mitten</span>
        </Link>
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open navigation"
          aria-expanded={open}
          className="rounded-md p-1.5 text-muted hover:bg-sunken hover:text-fg"
        >
          <Icon name="menu" className="size-5" />
        </button>
      </header>

      <aside className="fixed inset-y-0 left-0 z-20 hidden w-60 border-r border-line bg-raised lg:block">
        {rail("rail")}
      </aside>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => setOpen(false)}
            className="absolute inset-0 bg-black/40"
          />
          <aside className="absolute inset-y-0 left-0 w-64 border-r border-line bg-raised shadow-xl">
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close navigation"
              className="absolute top-4 right-3 rounded-md p-1 text-faint hover:text-fg"
            >
              <Icon name="close" className="size-4" />
            </button>
            {rail("drawer")}
          </aside>
        </div>
      )}
    </>
  )
}

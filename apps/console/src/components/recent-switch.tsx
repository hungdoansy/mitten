"use client"

import { createContext, useCallback, useContext, useEffect, useState } from "react"

import { Icon } from "./icons"

/** How long a switch an admin just flipped stays marked: its callout shown, its badge blinking. */
const SHOWN_MS = 5000
const FADE_MS = 300

type Recent = { id: string; message: string; at: number }

const RecentSwitchContext = createContext<{
  recent: Recent | null
  announce: (id: string, message: string) => void
} | null>(null)

/**
 * Remembers the switch an admin just flipped for a few seconds. A row can move when its switch
 * changes (waiting channels sort first), so the page says what changed in a callout and blinks the
 * row's badge instead of leaving the answer beside a button that may have moved.
 */
export function RecentSwitchProvider({ children }: { children: React.ReactNode }) {
  const [recent, setRecent] = useState<Recent | null>(null)
  const announce = useCallback((id: string, message: string) => setRecent({ id, message, at: Date.now() }), [])

  useEffect(() => {
    if (!recent) return
    const timer = setTimeout(() => setRecent(null), SHOWN_MS)
    return () => clearTimeout(timer)
  }, [recent])

  return <RecentSwitchContext.Provider value={{ recent, announce }}>{children}</RecentSwitchContext.Provider>
}

/** The announcer, or undefined outside a provider (the caller then shows its answer itself). */
export function useAnnounceSwitch() {
  return useContext(RecentSwitchContext)?.announce
}

/** What the last switch did, sliding in and fading out on its own. */
export function SwitchCallout() {
  const recent = useContext(RecentSwitchContext)?.recent ?? null
  const [shown, setShown] = useState<Recent | null>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (recent) {
      setShown(recent)
      const frame = requestAnimationFrame(() => setVisible(true))
      return () => cancelAnimationFrame(frame)
    }
    setVisible(false)
    const timer = setTimeout(() => setShown(null), FADE_MS)
    return () => clearTimeout(timer)
  }, [recent])

  if (!shown) return null
  return (
    <div
      className={`grid transition-all duration-300 ease-out ${
        visible ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] -translate-y-1 opacity-0"
      }`}
    >
      <div className="overflow-hidden">
        <p
          role="status"
          className="flex items-start gap-2 rounded-lg border border-ok/30 bg-ok-soft px-4 py-3 text-sm text-ok"
        >
          <Icon name="check" className="mt-0.5 size-4 shrink-0" />
          {shown.message}
        </p>
      </div>
    </div>
  )
}

/** Blinks what it wraps (a status badge) while its switch is the one just flipped. */
export function SwitchHighlight({ id, children }: { id: string; children: React.ReactNode }) {
  const lit = useContext(RecentSwitchContext)?.recent?.id === id
  return (
    <span
      className={`inline-flex rounded-full ${
        lit ? "ring-2 ring-fg/30 ring-offset-2 ring-offset-raised motion-safe:animate-pulse" : ""
      }`}
    >
      {children}
    </span>
  )
}

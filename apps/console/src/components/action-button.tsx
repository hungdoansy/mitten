"use client"

import { useState, useTransition } from "react"

import type { ActionResult } from "@mitten/wire"

import { Icon, type IconName } from "./icons"
import { useAnnounceSwitch } from "./recent-switch"
import { buttonClass } from "./ui"

/**
 * A button that runs one admin server action, asks first when `confirm` is given, and shows
 * the bot's answer beside itself. The action arrives already bound to its target by the server
 * component that renders this, so nothing here decides what gets acted on. With `announces`, a
 * success goes to the page's switch callout instead, marking that switch (see `recent-switch.tsx`).
 */
export function ActionButton({
  action,
  label,
  pendingLabel = "Working…",
  confirm,
  variant = "secondary",
  icon,
  announces,
}: {
  action: () => Promise<ActionResult>
  label: string
  pendingLabel?: string
  confirm?: string
  variant?: keyof typeof buttonClass
  icon?: IconName
  /** The id of the switch this button flips. */
  announces?: string
}) {
  const [pending, startTransition] = useTransition()
  const [result, setResult] = useState<ActionResult | null>(null)
  const announce = useAnnounceSwitch()

  const run = () => {
    if (confirm && !window.confirm(confirm)) return
    setResult(null)
    startTransition(async () => {
      try {
        const answer = await action()
        if (answer.ok && announces && announce) announce(announces, answer.message)
        else setResult(answer)
      } catch {
        setResult({ ok: false, message: "The console could not reach the server. Reload and try again." })
      }
    })
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" onClick={run} disabled={pending} className={buttonClass[variant]}>
        {icon && <Icon name={icon} className={`size-3.5 ${pending ? "animate-spin" : ""}`} />}
        {pending ? pendingLabel : label}
      </button>
      {result && (
        <span role="status" className={`text-xs ${result.ok ? "text-ok" : "text-red-ink"}`}>
          {result.message}
        </span>
      )}
    </span>
  )
}

"use client"

import { useState } from "react"

import { Icon } from "./icons"

/** A value shown in mono with a copy button, for URLs an admin pastes into a host's settings. */
export function CopyField({ value }: { value: string }) {
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // Clipboard blocked (insecure origin, permissions): the value is still selectable.
    }
  }

  return (
    <span className="flex min-w-0 items-center gap-2 rounded-lg border border-line bg-sunken py-1.5 pr-1.5 pl-3">
      <code className="min-w-0 flex-1 truncate font-mono text-xs select-all" title={value}>
        {value}
      </code>
      <button
        type="button"
        onClick={copy}
        aria-label={copied ? "Copied" : "Copy"}
        title={copied ? "Copied" : "Copy"}
        className="rounded-md p-1 text-faint transition-colors hover:bg-raised hover:text-fg"
      >
        <Icon name={copied ? "check" : "copy"} className={`size-3.5 ${copied ? "text-ok" : ""}`} />
      </button>
    </span>
  )
}

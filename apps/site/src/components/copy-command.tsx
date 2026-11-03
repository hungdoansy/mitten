"use client"

import { useState } from "react"

/** A shell command with a copy button; the button says "Copied" for a moment after a copy. */
export function CopyCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(command)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {}
  }

  return (
    <div className="group flex items-center justify-between gap-3 rounded-lg border border-line bg-sunken py-2 pr-2 pl-4">
      <code className="mono min-w-0 overflow-x-auto text-[13px] whitespace-nowrap text-fg">
        <span className="text-faint select-none">$ </span>
        {command}
      </code>
      <button
        type="button"
        onClick={copy}
        className="mono shrink-0 rounded-md px-2.5 py-1 text-[11px] text-muted transition-colors hover:bg-raised hover:text-fg"
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  )
}

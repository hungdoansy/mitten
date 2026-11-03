"use client"

import { useState } from "react"

/**
 * A snippet to paste somewhere other than a shell (`.env` lines, YAML, a Slack message), kept on
 * its own lines, with a copy button. Shell commands use CopyCommand.
 */
export function CodeBlock({ code }: { code: string }) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {}
  }

  return (
    <div className="relative rounded-lg border border-line bg-sunken">
      <pre className="mono overflow-x-auto py-3 pr-20 pl-4 text-[13px] leading-relaxed text-fg">
        <code>{code}</code>
      </pre>
      <button
        type="button"
        onClick={copy}
        className="mono absolute top-1.5 right-2 rounded-md px-2.5 py-1 text-[11px] text-muted transition-colors hover:bg-raised hover:text-fg"
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  )
}

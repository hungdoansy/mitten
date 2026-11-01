import Link from "next/link"

import type { PauseState } from "@mitten/wire"

import { formatDateTime, timeAgo } from "@/lib/format"

import { Icon } from "./icons"
import { linkClass } from "./ui"

/** The bot is paused: who did it, when, and what that means for Slack. Resuming is on Health. */
export function PausedNotice({ paused, now = Date.now() }: { paused: PauseState; now?: number }) {
  return (
    <div
      role="status"
      className="flex items-start gap-3 rounded-xl border border-warn/40 bg-warn-soft px-4 py-3 text-sm"
    >
      <Icon name="pause" className="mt-0.5 size-4 shrink-0 text-warn" />
      <p>
        <span className="font-medium">mitten is paused.</span>{" "}
        <span className="text-muted">
          {paused.byEmail} paused it <span title={formatDateTime(paused.at)}>{timeAgo(paused.at, now)}</span>. Webhooks
          are dropped and Slack gets a &ldquo;paused&rdquo; reply until it is resumed from{" "}
          <Link href="/health" className={linkClass}>
            Health
          </Link>
          .
        </span>
      </p>
    </div>
  )
}

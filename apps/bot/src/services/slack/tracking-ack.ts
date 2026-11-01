import type { PrRef } from "@/providers/types"
import { noun, refLabel } from "@/utils/formatters"
import { escapeMrkdwn } from "@/utils/slack"

/**
 * One line of the "Now tracking" reply: the PR's title when the host let us read it, or a hint
 * that the App/token cannot see it. Tracking happens either way — this only says how well.
 */
export function ackLine(ref: PrRef, title: string | null): string {
  const label = `<${ref.url}|${refLabel(ref)}>`
  if (title === null) return `• ${label}: _can't read this ${noun(ref.kind)}. Is the App/token installed on it?_`
  return `• ${label}: ${escapeMrkdwn(title)}`
}

/** The hint for links on a host with no enabled adapter. */
export function unconfiguredHostHint(host: string): string {
  return `mitten isn't set up for ${host} on this workspace.`
}

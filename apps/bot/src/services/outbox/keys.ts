import { createHash } from "node:crypto"

import type { ProviderKind } from "@/providers/types"

/**
 * Each notice's delivered-marker key (`delivered:{key}`), which is also its Bull job id. A key is
 * fixed when the notice is queued and travels on the job, so a retry of that job sees its own mark.
 */

/** `{provider}:{deliveryId}:{channelId}:{trackingId}`: delivery ids are only unique within one provider. */
export function eventKey(provider: ProviderKind, deliveryId: string, channelId: string, trackingId: number): string {
  return `${provider}:${deliveryId}:${channelId}:${trackingId}`
}

/** Marked apart from its event, so a retry after the notice posted but the event failed does not announce twice. */
export function joinedKey(eventKey: string): string {
  return `${eventKey}:joined`
}

export function reactionKey(eventKey: string): string {
  return `${eventKey}:reaction`
}

function digest(parts: readonly (string | number)[]): string {
  return createHash("sha256")
    .update([...parts].map(String).sort().join(","))
    .digest("hex")
    .slice(0, 16)
}

/**
 * A "Now tracking" reply. `at` makes a later re-track of the same PRs on the same message a new
 * reply rather than one the delivered mark already covers.
 */
export function trackedKey(channelId: string, messageTs: string, refKeys: readonly string[], at: number): string {
  return `tracked:${channelId}:${messageTs}:${digest(refKeys)}:${at}`
}

/** An untrack confirmation in one thread; `at` for the same reason as `trackedKey`. */
export function untrackedKey(channelId: string, threadTs: string, trackingIds: readonly number[], at: number): string {
  return `untracked:${channelId}:${threadTs}:${digest(trackingIds)}:${at}`
}

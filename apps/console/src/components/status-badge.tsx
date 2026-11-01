import type { TrackingStatus } from "@mitten/wire"

import { Badge } from "./ui"

export function StatusBadge({ status }: { status: TrackingStatus }) {
  const tone = status === "TRACKING" ? "ok" : status === "PAUSED" ? "warn" : "neutral"
  return <Badge tone={tone}>{status.charAt(0) + status.slice(1).toLowerCase()}</Badge>
}

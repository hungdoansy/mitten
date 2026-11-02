import type { ActivityRow, SlackUserKind, TrackingSwitch } from "@mitten/wire"

/** Words for the Users pages, kept apart from the markup so they read the same on both. */

export const KIND_LABELS: Record<SlackUserKind, string> = {
  MEMBER: "Member",
  GUEST: "Guest",
  EXTERNAL: "Other organization",
}

const DEFAULT_NAMES: Record<SlackUserKind, string> = {
  MEMBER: "full members",
  GUEST: "guests",
  EXTERNAL: "people from other organizations",
}

/** "On (set by admin)", "Off (guest default)". */
export function trackingLabel(tracking: TrackingSwitch, kind: SlackUserKind): string {
  const state = tracking.mayTrack ? "On" : "Off"
  if (tracking.source === "admin") return `${state} (set by admin)`
  return `${state} (${KIND_LABELS[kind].toLowerCase()} default)`
}

/** The line under a person's switch: where the answer comes from. */
export function trackingSource(tracking: TrackingSwitch, kind: SlackUserKind, defaultForKind: boolean): string {
  if (tracking.source === "default") {
    return `Uses the default for ${DEFAULT_NAMES[kind]} (${defaultForKind ? "on" : "off"}).`
  }
  const when = tracking.setAt
    ? ` on ${new Date(tracking.setAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Ho_Chi_Minh" })}`
    : ""
  return `Set by ${tracking.setByEmail ?? "an admin"}${when}. The default for ${DEFAULT_NAMES[kind]} is ${defaultForKind ? "on" : "off"}.`
}

const PROVIDER_NAMES: Record<string, string> = { github: "GitHub", gitlab: "GitLab" }

/** One activity line, without its channel or PR (the page links those). */
export function activityText(activity: ActivityRow): string {
  const detail = activity.detail ?? ""
  switch (activity.kind) {
    case "TRACKED":
      return "Tracked a PR"
    case "UNTRACKED":
      return detail ? `Stopped tracking ${detail}` : "Stopped tracking"
    case "REFUSED":
      return detail === "channel_off"
        ? "Was refused: mitten is off in the channel"
        : "Was refused: tracking is off for them"
    case "LINKED":
      return `Linked their ${PROVIDER_NAMES[detail] ?? detail} account`
    case "UNLINKED":
      return `Unlinked their ${PROVIDER_NAMES[detail] ?? detail} account`
    case "COMMAND":
      return `Ran /mitten ${detail}`
    case "SWITCH_CHANGED":
      return `Tracking ${detail}`
  }
}

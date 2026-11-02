import type { AccessSettingValues, SlackUserKind } from "@mitten/wire"

/**
 * What the review step says about each change before an admin saves: the setting, its old and new
 * value, and what it will do, with the numbers that make it concrete. Pure, so every sentence is
 * tested.
 */

export interface SettingChange {
  field: keyof AccessSettingValues
  title: string
  from: boolean
  to: boolean
  effect: string
}

export interface ReachCounts {
  /** People on the Users page with no switch of their own, by kind. */
  withoutSwitch: Record<SlackUserKind, number>
  /** Channels mitten is in now. */
  channelsIn: number
}

export const SETTING_TITLES: Record<keyof AccessSettingValues, string> = {
  newChannelsOn: "Turn mitten on in new channels",
  sharedChannelsOn: "Turn mitten on in channels shared with other organizations",
  membersMayTrack: "Full members",
  guestsMayTrack: "Guests",
  externalMayTrack: "People from other organizations",
  dmAdminsOnApproval: "DM admins when something needs approval",
}

const ORDER = Object.keys(SETTING_TITLES) as (keyof AccessSettingValues)[]

const KIND_OF: Partial<Record<keyof AccessSettingValues, SlackUserKind>> = {
  membersMayTrack: "MEMBER",
  guestsMayTrack: "GUEST",
  externalMayTrack: "EXTERNAL",
}

const PEOPLE: Record<SlackUserKind, [string, string]> = {
  MEMBER: ["full member", "full members"],
  GUEST: ["guest", "guests"],
  EXTERNAL: ["person from another organization", "people from other organizations"],
}

const channels = (n: number) => `${n} channel${n === 1 ? "" : "s"}`

function effectOf(field: keyof AccessSettingValues, to: boolean, counts: ReachCounts): string {
  const kind = KIND_OF[field]
  if (kind) {
    const n = counts.withoutSwitch[kind]
    const [one, many] = PEOPLE[kind]
    if (n === 0) {
      return `No ${many} without their own switch are on the Users page yet. The next one to try ${to ? "can" : "cannot"} track PRs.`
    }
    const who = `${n} ${n === 1 ? one : many} without their own switch`
    return `${who} ${to ? "can now track PRs" : "can no longer track PRs"}. People you switched one by one keep their switch.`
  }
  switch (field) {
    case "newChannelsOn":
      return `No change to the ${channels(counts.channelsIn)} mitten is in now. The next channel it is invited to ${
        to ? "starts working right away" : "will wait for an admin"
      }.`
    case "sharedChannelsOn":
      return to
        ? "No change to channels mitten is in now. The next shared channel it is invited to starts working right away, and its members from other organizations see what it posts there."
        : "No change to channels mitten is in now. The next shared channel it is invited to will wait for an admin."
    default:
      return to
        ? "Admins get a DM the next time a channel or a person needs approval."
        : "Admins will not be told about waiting channels or refused people; check Channels and Users yourself."
  }
}

/** Every setting whose draft differs from what is saved, in the page's order. */
export function describeChanges(
  saved: AccessSettingValues,
  draft: AccessSettingValues,
  counts: ReachCounts
): SettingChange[] {
  return ORDER.filter((field) => saved[field] !== draft[field]).map((field) => ({
    field,
    title: SETTING_TITLES[field],
    from: saved[field],
    to: draft[field],
    effect: effectOf(field, draft[field], counts),
  }))
}

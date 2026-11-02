import { DEFAULT_ACCESS_SETTINGS } from "@mitten/wire"

import { describeChanges } from "../describe-changes"

const counts = { withoutSwitch: { MEMBER: 12, GUEST: 3, EXTERNAL: 1 }, channelsIn: 12 }

describe("describeChanges", () => {
  it("lists nothing when nothing changed", () => {
    expect(describeChanges(DEFAULT_ACCESS_SETTINGS, { ...DEFAULT_ACCESS_SETTINGS }, counts)).toEqual([])
  })

  it("says how many people a default reaches, and that switches stay", () => {
    const [change] = describeChanges(
      DEFAULT_ACCESS_SETTINGS,
      { ...DEFAULT_ACCESS_SETTINGS, guestsMayTrack: true },
      counts
    )
    expect(change).toMatchObject({ field: "guestsMayTrack", from: false, to: true })
    expect(change?.effect).toBe(
      "3 guests without their own switch can now track PRs. People you switched one by one keep their switch."
    )
  })

  it("uses the singular for one person", () => {
    const [change] = describeChanges(
      DEFAULT_ACCESS_SETTINGS,
      { ...DEFAULT_ACCESS_SETTINGS, externalMayTrack: true },
      counts
    )
    expect(change?.effect).toMatch(/^1 person from another organization without their own switch can now/)
  })

  it("says who a default reaches next when nobody is affected yet", () => {
    const [change] = describeChanges(
      DEFAULT_ACCESS_SETTINGS,
      { ...DEFAULT_ACCESS_SETTINGS, membersMayTrack: false },
      { ...counts, withoutSwitch: { MEMBER: 0, GUEST: 0, EXTERNAL: 0 } }
    )
    expect(change?.effect).toBe(
      "No full members without their own switch are on the Users page yet. The next one to try cannot track PRs."
    )
  })

  it("says a channel default leaves the channels mitten is in alone", () => {
    const [change] = describeChanges(
      DEFAULT_ACCESS_SETTINGS,
      { ...DEFAULT_ACCESS_SETTINGS, newChannelsOn: false },
      counts
    )
    expect(change?.effect).toBe(
      "No change to the 12 channels mitten is in now. The next channel it is invited to will wait for an admin."
    )
  })

  it("warns that turning shared channels on shows posts to other organizations", () => {
    const [change] = describeChanges(
      DEFAULT_ACCESS_SETTINGS,
      { ...DEFAULT_ACCESS_SETTINGS, sharedChannelsOn: true },
      counts
    )
    expect(change?.effect).toContain("members from other organizations see what it posts")
  })

  it("says what turning approval DMs off leaves to the admins", () => {
    const [change] = describeChanges(
      DEFAULT_ACCESS_SETTINGS,
      { ...DEFAULT_ACCESS_SETTINGS, dmAdminsOnApproval: false },
      counts
    )
    expect(change?.effect).toContain("check Channels and Users yourself")
  })

  it("keeps the page's order", () => {
    const changes = describeChanges(
      DEFAULT_ACCESS_SETTINGS,
      { ...DEFAULT_ACCESS_SETTINGS, dmAdminsOnApproval: false, newChannelsOn: false },
      counts
    )
    expect(changes.map((c) => c.field)).toEqual(["newChannelsOn", "dmAdminsOnApproval"])
  })
})

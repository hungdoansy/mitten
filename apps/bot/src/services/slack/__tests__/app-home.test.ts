// app-home renders the dispatcher's help lines; the dispatcher imports Prisma, the cache, the
// linking, access and untrack services (which opens Bull queues). Stub them so the module loads
// without I/O, and Jest can exit when run on its own.
jest.mock("@/database/prisma", () => ({ prismaClient: {} }))
jest.mock("@/services/cache", () => ({ cacheService: {} }))
jest.mock("@/services/linking", () => ({}))
jest.mock("@/services/access", () => ({}))
jest.mock("@/services/slack-users", () => ({}))
jest.mock("@/services/slack/untrack", () => ({}))
jest.mock("@/utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

import { ACTIONS } from "@/constants"
import { type AccountRow, getAccountBlocks, getHomeBlocks, getOverviewBlocks } from "@/services/slack/app-home"
import { VERBS } from "@/services/slack/commands"

/** Flatten a block list to searchable text — assert on content, not block JSON. */
function textOf(blocks: unknown[]): string {
  return JSON.stringify(blocks)
}

const LINK = { username: "hungdoansy", createdAt: new Date("2026-01-15T00:00:00Z") }
const githubLinked: AccountRow = { provider: "github", linkable: true, link: LINK }
const githubUnlinked: AccountRow = { provider: "github", linkable: true, link: null }
const gitlabUnlinkable: AccountRow = { provider: "gitlab", linkable: false, link: null }

describe("getOverviewBlocks", () => {
  const text = textOf(getOverviewBlocks())

  it("says what mitten is for", () => {
    expect(text).toContain("syncs pull requests into Slack threads")
  })

  // Rendered from the dispatcher's verb table rather than hand-written, so a verb
  // added later cannot go undocumented on the one page people visit to find out what exists.
  it("lists every command verb", () => {
    for (const verb of VERBS) expect(text).toContain(`/mitten ${verb.usage}`)
  })

  it("explains every way to start tracking a PR", () => {
    for (const trigger of ["post a PR link with the word", ":mitten:", "Track PRs"]) expect(text).toContain(trigger)
  })
})

describe("getAccountBlocks", () => {
  it("offers a link button carrying the provider when not linked", () => {
    const text = textOf(getAccountBlocks([githubUnlinked]))
    expect(text).toContain(`"action_id":"${ACTIONS.LINK_ACCOUNT}"`)
    expect(text).toContain('"value":"github"')
    expect(text).not.toContain(`"action_id":"${ACTIONS.UNLINK_ACCOUNT}"`)
  })

  it("shows the username and an unlink button when linked", () => {
    const text = textOf(getAccountBlocks([githubLinked]))
    expect(text).toContain("@hungdoansy")
    expect(text).toContain(ACTIONS.UNLINK_ACCOUNT)
    expect(text).not.toContain(`"action_id":"${ACTIONS.LINK_ACCOUNT}"`)
  })

  it("says linking isn't configured for a provider without OAuth, with no button", () => {
    const text = textOf(getAccountBlocks([gitlabUnlinkable]))
    expect(text).toContain("*GitLab*: linking isn't configured here")
    expect(text).not.toContain(`"action_id":"${ACTIONS.LINK_ACCOUNT}"`)
  })

  it("gives every enabled provider its own line", () => {
    const text = textOf(getAccountBlocks([githubLinked, gitlabUnlinkable]))
    expect(text).toContain("*GitHub*")
    expect(text).toContain("*GitLab*")
  })

  // The server runs in UTC; a VN reader must not see the previous day.
  it("renders the link date in Vietnam time", () => {
    const text = textOf(
      getAccountBlocks([{ ...githubLinked, link: { ...LINK, createdAt: new Date("2026-01-15T18:00:00Z") } }])
    )
    expect(text).toContain("16/01/2026")
  })
})

describe("home tab composition", () => {
  // Link state is per-user housekeeping, not what the bot is for, so it must not be the first
  // thing a newcomer reads.
  it("puts the overview above the accounts", () => {
    const rendered = textOf(getHomeBlocks([githubUnlinked]))
    expect(rendered.indexOf("syncs pull requests into Slack threads")).toBeLessThan(rendered.indexOf("Your accounts"))
  })

  it("shows the same overview whether or not anything is linked", () => {
    const overview = textOf(getOverviewBlocks())
    expect(textOf(getHomeBlocks([githubUnlinked]))).toContain(overview.slice(1, -1))
    expect(textOf(getHomeBlocks([githubLinked]))).toContain(overview.slice(1, -1))
  })
})

describe("getHomeBlocks: may this person track", () => {
  const text = (blocks: unknown[]) => JSON.stringify(blocks)

  it("says so either way", () => {
    expect(text(getHomeBlocks([], false, true))).toContain("You can track PRs.")
    expect(text(getHomeBlocks([], false, false))).toContain(
      "Tracking is off for you. Ask a mitten admin to turn it on."
    )
  })

  it("says nothing when Slack could not tell", () => {
    expect(text(getHomeBlocks([], false, null))).not.toMatch(/track PRs\.|Tracking is off/)
  })
})

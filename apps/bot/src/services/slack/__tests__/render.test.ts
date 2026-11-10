import type { PrEvent, PrRef } from "@/providers/types"
import { renderNotice } from "@/services/slack/render"
import { EVENT_EMOJI } from "@/constants"
import { NOTICE_KIND } from "@/services/outbox/types"

const ref: PrRef = {
  kind: "github",
  host: "github.com",
  repoPath: "acme/api",
  number: 12,
  url: "https://github.com/acme/api/pull/12",
}
const commented: PrEvent = {
  type: "commented",
  ref,
  actor: { providerUserId: "1", username: "alice" },
  body: "thanks @bob",
  url: "https://github.com/acme/api/pull/12#c1",
}

describe("renderNotice", () => {
  it("rebuilds the body tags a job carried as pairs, so a linked person is still tagged", () => {
    const message = renderNotice({
      kind: NOTICE_KIND.EVENT,
      event: commented,
      mentions: { actor: "@alice", inBody: [["bob", "<@U2>"]] },
      sharedThread: false,
    })
    expect(JSON.stringify(message)).toContain("<@U2>")
  })

  it("names the PR in an event only when the thread tracks more than one", () => {
    const merged: PrEvent = { type: "merged", ref, actor: commented.actor }
    const alone = renderNotice({
      kind: NOTICE_KIND.EVENT,
      event: merged,
      mentions: { actor: "@alice" },
      sharedThread: false,
    })
    const shared = renderNotice({
      kind: NOTICE_KIND.EVENT,
      event: merged,
      mentions: { actor: "@alice" },
      sharedThread: true,
    })
    expect(JSON.stringify(alone.blocks)).not.toContain(`<${ref.url}|`)
    expect(JSON.stringify(shared.blocks)).toContain(`<${ref.url}|acme/api#12>`)
  })

  it("announces someone joining the thread", () => {
    expect(renderNotice({ kind: NOTICE_KIND.JOINED, mention: "<@U3>" }).text).toBe(
      `${EVENT_EMOJI.JOINED} <@U3> joined the thread`
    )
  })

  it("lists each tracked PR with its title, or the hint when the host would not show it", () => {
    const text = JSON.stringify(
      renderNotice({
        kind: NOTICE_KIND.TRACKED,
        lines: [
          { ref, title: "Fix login" },
          { ref: { ...ref, number: 13, url: "https://github.com/acme/api/pull/13" }, title: null },
        ],
      }).blocks
    )
    expect(text).toContain("Now tracking")
    expect(text).toContain("Fix login")
    expect(text).toContain("can't read this PR")
  })

  it("says who untracked, and marks it when it came from the console", () => {
    const prs = [{ kind: ref.kind, url: ref.url, repoPath: ref.repoPath, number: ref.number }]
    const slack = JSON.stringify(
      renderNotice({ kind: NOTICE_KIND.UNTRACKED, prs, actor: { slackUserId: "U9", source: "slack" } }).blocks
    )
    const console = JSON.stringify(
      renderNotice({ kind: NOTICE_KIND.UNTRACKED, prs, actor: { slackUserId: "U9", source: "console" } }).blocks
    )
    expect(slack).toContain("Untracked by <@U9>")
    expect(slack).not.toContain("admin console")
    expect(console).toContain("from the admin console")
  })

  it("calls GitLab MRs MRs, in the words and in each link's label", () => {
    const mr = { kind: "gitlab" as const, url: "https://gitlab.com/g/p/-/merge_requests/1", repoPath: "g/p", number: 1 }
    const one = renderNotice({ kind: NOTICE_KIND.UNTRACKED, prs: [mr], actor: { slackUserId: "U9", source: "slack" } })
    expect(one.text).toBe("Stopped tracking MR")
    expect(JSON.stringify(one.blocks)).toContain("|g/p!1>")
    const both = renderNotice({
      kind: NOTICE_KIND.UNTRACKED,
      prs: [mr, { kind: ref.kind, url: ref.url, repoPath: ref.repoPath, number: ref.number }],
      actor: { slackUserId: "U9", source: "slack" },
    })
    expect(both.text).toBe("Stopped tracking MRs and PRs")
  })
})

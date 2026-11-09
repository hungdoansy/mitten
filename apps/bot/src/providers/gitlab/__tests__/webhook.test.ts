import { readFileSync } from "node:fs"
import path from "node:path"

import { isGitlabBot, parseGitlabWebhook, verifyGitlabToken } from "@/providers/gitlab/webhook"

jest.mock("@/utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

/** The docs' MR examples live on gitlab.example.com, the note examples on example.com. */
const MR_HOST = "gitlab.example.com"
const NOTE_HOST = "example.com"

function fixture(name: string): any {
  return JSON.parse(readFileSync(path.join(__dirname, "fixtures", name), "utf8"))
}

function request(payload: any, headers: Record<string, string | undefined> = {}) {
  return {
    headers: { "x-gitlab-event": payload._event, "x-gitlab-event-uuid": "uuid-1", ...headers },
    rawBody: Buffer.from(JSON.stringify(payload)),
  }
}

const parse = (name: string, host = name.startsWith("note") ? NOTE_HOST : MR_HOST) =>
  parseGitlabWebhook(request(fixture(name)), host)
const events = (name: string, host?: string) => parse(name, host).events

const MR_REF = {
  kind: "gitlab",
  host: MR_HOST,
  repoPath: "flightjs/flight-management",
  number: 16,
  url: "http://gitlab.example.com/flightjs/flight-management/-/merge_requests/16",
}
const MR_ACTOR = { providerUserId: "1", username: "agarcia" }

describe("parseGitlabWebhook — Merge Request Hook", () => {
  it("maps an update that moved the source branch to pushed, with a compare link", () => {
    expect(events("mr-update-push.json")).toEqual([
      {
        type: "pushed",
        ref: MR_REF,
        actor: MR_ACTOR,
        headSha: "e59094b8de0f2f91abbe4760a52d9137260252d8",
        compareUrl:
          "http://gitlab.example.com/flightjs/flight-management/-/compare/da1560886d4f094c3e6c9ef40349f7d38b5d27d7...e59094b8de0f2f91abbe4760a52d9137260252d8",
      },
    ])
  })

  it("drops an update without oldrev (a title, label or reviewer edit)", () => {
    expect(events("mr-update-title.json")).toEqual([])
  })

  it("maps a submitted review that requests changes to reviewed/changes_requested", () => {
    const expected = [{ type: "reviewed", ref: MR_REF, actor: MR_ACTOR, state: "changes_requested" }]
    expect(events("mr-update-request-changes.json")).toEqual(expected)
    // Deliveries write the transition as { previous, current }, the docs as [previous, current].
    const payload = fixture("mr-update-request-changes.json")
    const [previous, current] = payload.changes.reviewers
    payload.changes.reviewers = { previous, current }
    expect(parseGitlabWebhook(request(payload), MR_HOST).events).toEqual(expected)
  })

  it("posts nothing when the reviewer already requested changes, or someone else did", () => {
    const again = fixture("mr-update-request-changes.json")
    again.changes.reviewers[0][0].state = "requested_changes"
    expect(parseGitlabWebhook(request(again), MR_HOST).events).toEqual([])
    const other = fixture("mr-update-request-changes.json")
    for (const list of other.changes.reviewers) list[0].id = 99
    expect(parseGitlabWebhook(request(other), MR_HOST).events).toEqual([])
  })

  it.each([
    ["mr-merge.json", "merged"],
    ["mr-close.json", "closed"],
    ["mr-reopen.json", "reopened"],
  ])("maps %s to %s", (name, type) => {
    expect(events(name)).toEqual([{ type, ref: MR_REF, actor: MR_ACTOR }])
  })

  it.each([
    ["mr-approval.json", "approved"],
    ["mr-approved.json", "approved"],
    ["mr-unapproval.json", "unapproved"],
  ])("maps a user's %s to reviewed/%s", (name, state) => {
    expect(events(name)).toEqual([{ type: "reviewed", ref: MR_REF, actor: MR_ACTOR, state }])
  })

  it("maps the unapproved that replaces unapproval when a revoke flips the MR's status", () => {
    const payload = fixture("mr-unapproval.json")
    payload.object_attributes.action = "unapproved"
    expect(parseGitlabWebhook(request(payload), MR_HOST).events).toEqual([
      { type: "reviewed", ref: MR_REF, actor: MR_ACTOR, state: "unapproved" },
    ])
  })

  it("drops a system approval reset caused by a push", () => {
    expect(events("mr-unapproval-system.json")).toEqual([])
  })

  it.each(["mr-open.json"])("drops %s", (name) => {
    expect(events(name)).toEqual([])
  })
})

describe("parseGitlabWebhook — Note Hook", () => {
  const NOTE_REF = {
    kind: "gitlab",
    host: NOTE_HOST,
    repoPath: "gitlab-org/gitlab-test",
    number: 1,
    url: "http://example.com/gitlab-org/gitlab-test/-/merge_requests/1",
  }

  it("maps a human note on an MR to commented, building the MR URL from the project", () => {
    const [event] = events("note-mr.json")
    expect(event).toEqual({
      type: "commented",
      ref: NOTE_REF,
      actor: { providerUserId: "1", username: "root" },
      body: "This MR needs work.",
      url: "http://example.com/gitlab-org/gitlab-test/merge_requests/1#note_1244",
    })
  })

  it("carries the file path of a diff note", () => {
    expect(events("note-mr-diff.json")[0]).toEqual(expect.objectContaining({ path: "app/models/user.rb" }))
  })

  it("drops a system note", () => {
    expect(events("note-mr-system.json")).toEqual([])
  })

  it("drops a note on an issue", () => {
    expect(events("note-issue.json")).toEqual([])
  })
})

describe("parseGitlabWebhook — envelope", () => {
  it("drops a payload from a project on another host", () => {
    expect(events("mr-merge.json", "gitlab.com")).toEqual([])
  })

  it("drops anything that is not an MR or note hook", () => {
    expect(
      parseGitlabWebhook(request(fixture("mr-merge.json"), { "x-gitlab-event": "Push Hook" }), MR_HOST).events
    ).toEqual([])
  })

  it.each(["mr-update-push.json", "mr-approval.json"])("drops a bot actor's %s", (name) => {
    const payload = fixture(name)
    payload.user.username = "project_42_bot_3f9a"
    expect(parseGitlabWebhook(request(payload), MR_HOST).events).toEqual([])
  })

  it.each([
    ["mr-merge.json", "merged"],
    ["mr-close.json", "closed"],
    ["mr-reopen.json", "reopened"],
  ])("still posts a bot actor's %s as %s, marked as a bot", (name, type) => {
    const payload = fixture(name)
    payload.user.username = "project_42_bot_3f9a"
    const { events } = parseGitlabWebhook(request(payload), MR_HOST)
    expect(events.map((e) => e.type)).toEqual([type])
    expect(events[0]?.actor.bot).toBe(true)
  })

  it("uses X-Gitlab-Event-UUID as the delivery id", () => {
    expect(parse("mr-merge.json").deliveryId).toBe("uuid-1")
  })

  it("falls back to the body's sha256 when the UUID header is missing", () => {
    const req = request(fixture("mr-merge.json"), { "x-gitlab-event-uuid": undefined })
    const first = parseGitlabWebhook(req, MR_HOST).deliveryId
    expect(first).toMatch(/^[0-9a-f]{64}$/)
    expect(parseGitlabWebhook(req, MR_HOST).deliveryId).toBe(first)
  })

  it("throws on a body that is not JSON, for the worker to drop", () => {
    expect(() =>
      parseGitlabWebhook({ headers: { "x-gitlab-event": "Merge Request Hook" }, rawBody: Buffer.from("nope") }, MR_HOST)
    ).toThrow()
  })
})

describe("verifyGitlabToken", () => {
  const req = (token?: string) => ({ headers: { "x-gitlab-token": token }, rawBody: Buffer.from("{}") })

  it("accepts the configured secret", () => {
    expect(verifyGitlabToken(req("s3cret"), "s3cret")).toBe(true)
  })

  it.each([
    ["a wrong token", "nope"],
    ["a missing token", undefined],
    ["an empty token", ""],
  ])("rejects %s", (_name, token) => {
    expect(verifyGitlabToken(req(token), "s3cret")).toBe(false)
  })
})

describe("isGitlabBot", () => {
  it.each(["project_42_bot_3f9a", "group_7_bot_abc", "renovate_bot", "deploy[bot]"])("treats %s as a bot", (name) => {
    expect(isGitlabBot(name)).toBe(true)
  })

  it.each(["root", "agarcia", "botanist", "bot_builder"])("treats %s as a person", (name) => {
    expect(isGitlabBot(name)).toBe(false)
  })
})

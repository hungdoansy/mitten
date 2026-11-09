jest.mock("@/utils/logger", () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }))

import { confirmGitlabEvent } from "@/providers/gitlab/confirm"
import type { PrEvent } from "@/providers/types"

const cfg = { baseUrl: "https://gitlab.acme.io", token: "glpat-x" }
const MR_URL = "https://gitlab.acme.io/platform/api/-/merge_requests/7"
const ref = { kind: "gitlab" as const, host: "gitlab.acme.io", repoPath: "platform/api", number: 7, url: MR_URL }
const forgedRef = { ...ref, url: "https://evil.example/x" }
const mallory = { providerUserId: "66", username: "mallory" }
const bea = { providerUserId: "3", username: "bea" }
const reply = (status: number, body: unknown = {}) => ({ ok: status < 300, status, json: async () => body })
const mr = (extra: object = {}) => reply(200, { state: "opened", web_url: MR_URL, author: { id: 9 }, ...extra })

/** Answers each API path from a table; anything else is a 404. */
function serve(routes: Record<string, ReturnType<typeof reply>>) {
  global.fetch = jest.fn(async (url: string) => {
    const path = url.replace("https://gitlab.acme.io/api/v4/projects/platform%2Fapi/merge_requests/7", "")
    return routes[path] ?? reply(404)
  }) as unknown as typeof fetch
}

const STATES = "/resource_state_events?per_page=100"
const NOTES = "/notes?sort=desc&order_by=created_at&per_page=100"

describe("confirmGitlabEvent", () => {
  const comment: PrEvent = {
    type: "commented",
    ref: forgedRef,
    actor: bea,
    body: "ship it @carl",
    mentioned: ["carl"],
    url: "https://evil.example/x#note_42",
    path: "forged.ts",
  }

  it("builds a comment from the note and the MR alone: author, body, path, link", async () => {
    serve({
      "": mr(),
      "/notes/42": reply(200, {
        id: 42,
        type: "DiffNote",
        body: "real text",
        author: { id: 66, username: "mallory" },
        position: { new_path: "src/a.ts" },
      }),
    })
    await expect(confirmGitlabEvent(cfg, comment)).resolves.toEqual({
      type: "commented",
      ref,
      actor: mallory,
      body: "real text",
      url: `${MR_URL}#note_42`,
      path: "src/a.ts",
    })
  })

  it("drops a comment whose note is not on the MR, or that names no note", async () => {
    serve({ "": mr() })
    await expect(confirmGitlabEvent(cfg, comment)).resolves.toBeNull()
    await expect(confirmGitlabEvent(cfg, { ...comment, url: MR_URL })).resolves.toBeNull()
  })

  it("confirms a close from the state history even after a reopen, naming who closed", async () => {
    serve({
      "": mr({ state: "opened" }),
      [STATES]: reply(200, [
        { state: "closed", user: { id: 66, username: "mallory" } },
        { state: "reopened", user: { id: 3, username: "bea" } },
      ]),
    })
    await expect(confirmGitlabEvent(cfg, { type: "closed", ref: forgedRef, actor: bea })).resolves.toEqual({
      type: "closed",
      ref,
      actor: mallory,
    })
  })

  it("drops a merge, close or reopen the state history never had", async () => {
    serve({ "": mr(), [STATES]: reply(200, [{ state: "closed", user: { id: 3, username: "bea" } }]) })
    await expect(confirmGitlabEvent(cfg, { type: "merged", ref, actor: bea })).resolves.toBeNull()
    await expect(confirmGitlabEvent(cfg, { type: "reopened", ref, actor: bea })).resolves.toBeNull()
  })

  it("drops a push whose commit is not on the MR, and rebuilds the compare link on the MR's project", async () => {
    serve({ "": mr({ sha: "abc1234" }), "/commits?per_page=100": reply(200, [{ id: "def5678" }]) })
    const push = (headSha: string): PrEvent => ({
      type: "pushed",
      ref: forgedRef,
      actor: bea,
      headSha,
      compareUrl: `https://gitlab.acme.io/other/project/-/compare/0000000...${headSha}`,
    })
    await expect(confirmGitlabEvent(cfg, push("9999999"))).resolves.toBeNull()
    await expect(confirmGitlabEvent(cfg, push("def5678"))).resolves.toEqual({
      type: "pushed",
      ref,
      actor: bea,
      headSha: "def5678",
      compareUrl: "https://gitlab.acme.io/platform/api/-/compare/0000000...def5678",
    })
  })

  it("confirms an approval from the approver list, or a system note after approvals were reset", async () => {
    const review = (actor: typeof bea, state: "approved" | "unapproved"): PrEvent => ({
      type: "reviewed",
      ref,
      actor,
      state,
    })
    serve({
      "": mr(),
      "/approvals": reply(200, { approved_by: [{ user: { id: 3, username: "bea" } }] }),
      [NOTES]: reply(200, []),
    })
    await expect(confirmGitlabEvent(cfg, review(bea, "approved"))).resolves.toEqual({
      type: "reviewed",
      ref,
      actor: bea,
      state: "approved",
    })
    await expect(confirmGitlabEvent(cfg, review(mallory, "approved"))).resolves.toBeNull()
    await expect(confirmGitlabEvent(cfg, review(bea, "unapproved"))).resolves.toBeNull()

    serve({
      "": mr(),
      "/approvals": reply(200, { approved_by: [] }),
      [NOTES]: reply(200, [
        { system: true, body: "approved this merge request", author: { id: 66, username: "mallory" } },
      ]),
    })
    await expect(confirmGitlabEvent(cfg, review(mallory, "approved"))).resolves.not.toBeNull()
  })

  it("confirms a request for changes only from a reviewer in that state", async () => {
    const asks = (actor: typeof bea): PrEvent => ({ type: "reviewed", ref, actor, state: "changes_requested" })
    serve({
      "": mr(),
      "/reviewers": reply(200, [
        { user: { id: 3, username: "bea" }, state: "requested_changes" },
        { user: { id: 66, username: "mallory" }, state: "approved" },
      ]),
    })
    await expect(confirmGitlabEvent(cfg, asks(bea))).resolves.toEqual({
      type: "reviewed",
      ref,
      actor: bea,
      state: "changes_requested",
    })
    await expect(confirmGitlabEvent(cfg, asks(mallory))).resolves.toBeNull()
  })

  it("posts unconfirmed when the token cannot read the MR", async () => {
    for (const status of [401, 403, 404]) {
      serve({ "": reply(status) })
      await expect(confirmGitlabEvent(cfg, comment)).resolves.toBe(comment)
    }
  })

  it("throws on a server error, so Bull retries", async () => {
    serve({ "": reply(502) })
    await expect(confirmGitlabEvent(cfg, comment)).rejects.toThrow("502")
  })
})

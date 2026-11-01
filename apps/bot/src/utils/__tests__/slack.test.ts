import type { PrRef } from "@/providers/types"
import {
  asksForReview,
  escapeMrkdwn,
  isProcessableMessageSubtype,
  selectUntrackedRefs,
  slackErrorCode,
} from "@/utils/slack"

describe("slackErrorCode", () => {
  it.each<[string, unknown, string | undefined]>([
    ["a code passed as is", "token_revoked", "token_revoked"],
    ["a failed API result", { ok: false, error: "missing_scope" }, "missing_scope"],
    [
      "the client's thrown platform error",
      { code: "slack_webapi_platform_error", data: { error: "invalid_auth" } },
      "invalid_auth",
    ],
    ["an Error with no Slack code", new Error("socket hang up"), undefined],
    ["an error field that is not a string", { error: { nested: true } }, undefined],
    ["null", null, undefined],
    ["undefined", undefined, undefined],
    ["a number", 42, undefined],
  ])("reads %s", (_label, failure, code) => {
    expect(slackErrorCode(failure)).toBe(code)
  })
})

describe("isProcessableMessageSubtype", () => {
  it.each([undefined, "file_share"])("acts on subtype %p", (subtype) => {
    expect(isProcessableMessageSubtype(subtype)).toBe(true)
  })

  it.each(["message_changed", "message_deleted", "channel_join", "bot_message"])("drops subtype %s", (subtype) => {
    expect(isProcessableMessageSubtype(subtype)).toBe(false)
  })
})

describe("selectUntrackedRefs", () => {
  const pr = (repoPath: string, number: number, url?: string): PrRef => ({
    kind: "github",
    host: "github.com",
    repoPath,
    number,
    url: url ?? `https://github.com/${repoPath}/pull/${number}`,
  })
  const api12 = pr("acme/api", 12)
  const web34 = pr("acme/web", 34)
  const tracked = (...refs: PrRef[]) => new Set(refs.map((r) => `github|github.com|${r.repoPath}|${r.number}`))

  it("keeps everything when the message tracks nothing yet", () => {
    expect(selectUntrackedRefs([api12, web34], new Set())).toEqual([api12, web34])
  })

  it("skips a PR the message already tracks", () => {
    expect(selectUntrackedRefs([api12, web34], tracked(api12))).toEqual([web34])
  })

  it("returns nothing on a repeat Track when every PR is live", () => {
    expect(selectUntrackedRefs([api12, web34], tracked(api12, web34))).toEqual([])
  })

  it("keeps one copy of a PR linked twice", () => {
    expect(selectUntrackedRefs([api12, web34, api12], new Set())).toEqual([api12, web34])
  })

  it("keeps the first spelling when two links name the same PR", () => {
    const shouted = pr("acme/api", 12, "https://github.com/Acme/API/pull/12/files")
    expect(selectUntrackedRefs([api12, shouted], new Set())).toEqual([api12])
  })

  it("treats another PR in a tracked repo as new", () => {
    const api99 = pr("acme/api", 99)
    expect(selectUntrackedRefs([api99], tracked(api12))).toEqual([api99])
  })
})

describe("escapeMrkdwn", () => {
  it.each([
    ["ship it <!channel>", "ship it &lt;!channel&gt;"],
    ["<!here> and <!everyone>", "&lt;!here&gt; and &lt;!everyone&gt;"],
    ["<!subteam^S123|@team>", "&lt;!subteam^S123|@team&gt;"],
    ["<@U0ABCDEF>", "&lt;@U0ABCDEF&gt;"],
  ])("defuses the mention in %s", (input, escaped) => {
    expect(escapeMrkdwn(input)).toBe(escaped)
  })

  it("encodes a literal ampersand, and does not re-encode the entities it adds", () => {
    expect(escapeMrkdwn("R&D <b>")).toBe("R&amp;D &lt;b&gt;")
    expect(escapeMrkdwn("&lt;")).toBe("&amp;lt;")
  })

  it.each(["feat(auth): add login", ""])("returns %p untouched", (text) => {
    expect(escapeMrkdwn(text)).toBe(text)
  })
})

describe("asksForReview", () => {
  const link = "<https://github.com/acme/api/pull/1>"

  it.each([`review ${link}`, `can someone Review this? ${link}`, `<@U1> review: ${link}`])(
    "is a request: %s",
    (text) => {
      expect(asksForReview(text)).toBe(true)
    }
  )

  it.each([
    `preview build ${link}`,
    `I reviewed ${link}`,
    "fyi <https://github.com/acme/code-review/pull/1>",
    "fyi https://github.com/acme/code-review/pull/1",
  ])("is not a request: %s", (text) => {
    expect(asksForReview(text)).toBe(false)
  })
})

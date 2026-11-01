import crypto from "node:crypto"

import {
  getGitHubEventId,
  isBot,
  parseGithubWebhook,
  verifyAndParseWebhookBody,
  verifyGitHubSignature,
} from "@/providers/github/webhook"

describe("isBot", () => {
  it.each(["dependabot[bot]", "dependabot", "github-actions[bot]", "renovate[bot]", "claude[bot]", "snyk-bot"])(
    "treats known automation login %s as a bot",
    (login) => {
      expect(isBot(login)).toBe(true)
    }
  )

  it("treats any login ending in [bot] as a bot", () => {
    expect(isBot("some-random-app[bot]")).toBe(true)
  })

  it.each(["octocat", "long", "dependabotter", "snyk-botany"])(
    "treats human-looking login %s as not a bot",
    (login) => {
      expect(isBot(login)).toBe(false)
    }
  )

  it("does not match the [bot] suffix mid-string", () => {
    expect(isBot("[bot]-impersonator")).toBe(false)
  })
})

describe("verifyGitHubSignature", () => {
  const secret = "webhook-secret"
  const body = Buffer.from(JSON.stringify({ action: "closed", pull_request: { merged: true } }))

  function sign(rawBody: Buffer, withSecret = secret): string {
    return `sha256=${crypto.createHmac("sha256", withSecret).update(rawBody).digest("hex")}`
  }

  it("accepts a signature computed with the configured secret", () => {
    expect(verifyGitHubSignature(body, sign(body), secret)).toBe(true)
  })

  it("rejects a missing signature (undefined header)", () => {
    expect(verifyGitHubSignature(body, undefined, secret)).toBe(false)
  })

  it("rejects an empty signature string", () => {
    expect(verifyGitHubSignature(body, "", secret)).toBe(false)
  })

  it("rejects a signature computed with a different secret", () => {
    expect(verifyGitHubSignature(body, sign(body, "wrong-secret"), secret)).toBe(false)
  })

  it("rejects a signature whose body was tampered with", () => {
    const forged = Buffer.from(JSON.stringify({ action: "closed", pull_request: { merged: false } }))
    expect(verifyGitHubSignature(forged, sign(body), secret)).toBe(false)
  })

  it("rejects a signature of the wrong length without throwing", () => {
    expect(() => verifyGitHubSignature(body, "sha256=deadbeef", secret)).not.toThrow()
    expect(verifyGitHubSignature(body, "sha256=deadbeef", secret)).toBe(false)
  })

  it("rejects a duplicated header parsed as an array", () => {
    expect(verifyGitHubSignature(body, [sign(body), sign(body)], secret)).toBe(false)
  })

  it("rejects an oversized header without allocating or throwing", () => {
    const huge = `sha256=${"a".repeat(10_000_000)}`
    expect(() => verifyGitHubSignature(body, huge, secret)).not.toThrow()
    expect(verifyGitHubSignature(body, huge, secret)).toBe(false)
  })

  it("accepts a valid signature surrounded by whitespace", () => {
    expect(verifyGitHubSignature(body, `  ${sign(body)}\n`, secret)).toBe(true)
  })
})

describe("verifyAndParseWebhookBody", () => {
  const secret = "webhook-secret"
  const body = Buffer.from(JSON.stringify({ action: "opened" }))
  const malformed = Buffer.from("not json")

  function sign(rawBody: Buffer): string {
    return `sha256=${crypto.createHmac("sha256", secret).update(rawBody).digest("hex")}`
  }

  it("returns the parsed payload for a correctly signed body", () => {
    expect(verifyAndParseWebhookBody(body, sign(body), secret)).toEqual({
      ok: true,
      payload: { action: "opened" },
    })
  })

  // The ordering regression: verification must run before JSON.parse, so an
  // unsigned malformed body is rejected as unsigned — never reported as bad JSON.
  it("rejects an unsigned malformed body as unsigned, not as bad JSON", () => {
    expect(verifyAndParseWebhookBody(malformed, undefined, secret)).toEqual({
      ok: false,
      reason: "invalid_signature",
    })
  })

  it("reports bad JSON only once the signature is valid", () => {
    const result = verifyAndParseWebhookBody(malformed, sign(malformed), secret)

    expect(result).toMatchObject({ ok: false, reason: "invalid_json" })
    expect(result).toHaveProperty("error", expect.any(SyntaxError))
  })

  it("rejects a body signed with a different secret", () => {
    const forged = `sha256=${crypto.createHmac("sha256", "wrong-secret").update(body).digest("hex")}`

    expect(verifyAndParseWebhookBody(body, forged, secret)).toEqual({
      ok: false,
      reason: "invalid_signature",
    })
  })

  // A wrong content type leaves the raw body parser's output as a non-Buffer;
  // that must be a clean 401 rather than a TypeError out of the HMAC.
  it.each([
    ["an empty object", {}],
    ["undefined", undefined],
    ["a string", '{"action":"opened"}'],
  ])("rejects %s body without throwing", (_label, rawBody) => {
    expect(() => verifyAndParseWebhookBody(rawBody, sign(body), secret)).not.toThrow()
    expect(verifyAndParseWebhookBody(rawBody, sign(body), secret)).toEqual({
      ok: false,
      reason: "invalid_signature",
    })
  })
})

const HOST = "github.com"
const PR_URL = "https://github.com/acme/api/pull/7"
const REF = { kind: "github", host: HOST, repoPath: "acme/api", number: 7, url: PR_URL }
const user = (login: string, id = 1) => ({ login, id })
const repository = { full_name: "Acme/API", html_url: "https://github.com/Acme/API" }

function parse(eventType: string, payload: object, deliveryId = "d1") {
  return parseGithubWebhook(
    {
      headers: { "x-github-event": eventType, "x-github-delivery": deliveryId },
      rawBody: Buffer.from(JSON.stringify({ repository, ...payload })),
    },
    HOST
  )
}

const events = (eventType: string, payload: object) => parse(eventType, payload).events

const review = (state: string, body: unknown = null, action = "submitted", login = "octocat") => ({
  action,
  pull_request: { html_url: PR_URL, number: 7 },
  review: { state, body, user: user(login), html_url: "https://r", id: 9 },
})

const comment = (action = "created", login = "octocat", extra: object = {}) => ({
  action,
  comment: { user: user(login), body: "hi", html_url: "https://c", id: 10, ...extra },
})

describe("parseGithubWebhook — reviews", () => {
  it("maps an approved review to reviewed/approved", () => {
    expect(events("pull_request_review", review("approved"))).toEqual([
      {
        type: "reviewed",
        ref: REF,
        actor: { providerUserId: "1", username: "octocat" },
        state: "approved",
        url: "https://r",
      },
    ])
  })

  it("maps changes_requested (regression: was dropped)", () => {
    expect(events("pull_request_review", review("changes_requested", "fix this"))).toEqual([
      expect.objectContaining({ type: "reviewed", state: "changes_requested", body: "fix this" }),
    ])
  })

  it("maps a commented review with a body", () => {
    expect(events("pull_request_review", review("commented", "a summary"))).toEqual([
      expect.objectContaining({ type: "reviewed", state: "commented", body: "a summary" }),
    ])
  })

  it("drops a commented review with no body (the empty inline-comment wrapper)", () => {
    expect(events("pull_request_review", review("commented", null))).toEqual([])
    expect(events("pull_request_review", review("commented", "   "))).toEqual([])
  })

  it("drops a commented review whose body is not a string (schema drift must not throw)", () => {
    expect(events("pull_request_review", review("commented", 42))).toEqual([])
    expect(events("pull_request_review", review("commented", {}))).toEqual([])
  })

  it("drops a dismissed review", () => {
    expect(events("pull_request_review", review("dismissed"))).toEqual([])
  })

  it("drops an edited review re-fire even when its state would otherwise post", () => {
    expect(events("pull_request_review", review("changes_requested", "fix", "edited"))).toEqual([])
    expect(events("pull_request_review", review("approved", null, "edited"))).toEqual([])
  })
})

describe("parseGithubWebhook — the PR author", () => {
  it("carries the PR author's id on a review", () => {
    const payload = { ...review("approved"), pull_request: { html_url: PR_URL, number: 7, user: user("alice", 2) } }
    expect(events("pull_request_review", payload)[0]).toEqual(expect.objectContaining({ authorId: "2" }))
  })

  it("carries it on a conversation comment, from the PR's issue", () => {
    const payload = { ...comment(), issue: { html_url: PR_URL, number: 7, pull_request: {}, user: user("alice", 2) } }
    expect(events("issue_comment", payload)[0]).toEqual(expect.objectContaining({ authorId: "2" }))
  })

  it("leaves it off when the payload has no author", () => {
    expect(events("pull_request_review", review("approved"))[0]).not.toHaveProperty("authorId")
  })
})

describe("parseGithubWebhook — comments", () => {
  const onPr = { issue: { html_url: PR_URL, number: 7, pull_request: {} } }

  it("maps a fresh PR conversation comment to commented", () => {
    expect(events("issue_comment", { ...comment(), ...onPr })).toEqual([
      {
        type: "commented",
        ref: REF,
        actor: { providerUserId: "1", username: "octocat" },
        body: "hi",
        url: "https://c",
      },
    ])
  })

  it("maps an inline review comment, carrying its file path", () => {
    const payload = {
      ...comment("created", "octocat", { path: "src/a.ts" }),
      pull_request: { html_url: PR_URL, number: 7 },
    }
    expect(events("pull_request_review_comment", payload)).toEqual([
      expect.objectContaining({ type: "commented", path: "src/a.ts" }),
    ])
  })

  it("drops an edited or deleted comment re-fire (regression: was re-posting)", () => {
    for (const action of ["edited", "deleted"]) {
      expect(events("issue_comment", { ...comment(action), ...onPr })).toEqual([])
      expect(
        events("pull_request_review_comment", { ...comment(action), pull_request: { html_url: PR_URL, number: 7 } })
      ).toEqual([])
    }
  })

  it("drops a comment event with no action", () => {
    const { action: _action, ...noAction } = comment()
    expect(events("issue_comment", { ...noAction, ...onPr })).toEqual([])
  })

  it("drops a comment on a plain issue", () => {
    expect(
      events("issue_comment", { ...comment(), issue: { html_url: "https://github.com/acme/api/issues/7", number: 7 } })
    ).toEqual([])
  })
})

describe("parseGithubWebhook — pull_request", () => {
  const pr = (over: object = {}) => ({
    html_url: PR_URL,
    number: 7,
    user: user("alice", 2),
    head: { sha: "abc" },
    ...over,
  })

  it("maps a merged close to merged, credited to the merger", () => {
    const [event] = events("pull_request", {
      action: "closed",
      sender: user("bob", 3),
      pull_request: pr({ merged: true, merged_by: user("bob", 3) }),
    })
    expect(event).toEqual({ type: "merged", ref: REF, actor: { providerUserId: "3", username: "bob" } })
  })

  it("credits the author when merged_by is absent (API merge, deleted user)", () => {
    const [event] = events("pull_request", { action: "closed", pull_request: pr({ merged: true, merged_by: null }) })
    expect(event).toEqual(
      expect.objectContaining({ type: "merged", actor: { providerUserId: "2", username: "alice" } })
    )
  })

  it("maps an unmerged close to closed, credited to the sender", () => {
    const [event] = events("pull_request", {
      action: "closed",
      sender: user("erin", 4),
      pull_request: pr({ merged: false }),
    })
    expect(event).toEqual({ type: "closed", ref: REF, actor: { providerUserId: "4", username: "erin" } })
  })

  it.each([
    ["merged", { action: "closed", pull_request: pr({ merged: true, merged_by: user("renovate[bot]", 9) }) }],
    ["closed", { action: "closed", sender: user("github-actions[bot]", 9), pull_request: pr({ merged: false }) }],
    ["reopened", { action: "reopened", sender: user("dependabot[bot]", 9), pull_request: pr() }],
  ])("still posts %s when a bot did it (automerge, merge queues), marked as a bot", (type, payload) => {
    const parsed = events("pull_request", payload)
    expect(parsed.map((e) => e.type)).toEqual([type])
    expect(parsed[0]?.actor.bot).toBe(true)
  })

  it("drops a push by a bot", () => {
    const payload = {
      action: "synchronize",
      sender: user("renovate[bot]", 9),
      pull_request: pr(),
      before: "a",
      after: "b",
    }
    expect(events("pull_request", payload)).toEqual([])
  })

  it("maps a reopen to reopened", () => {
    const [event] = events("pull_request", { action: "reopened", sender: user("frank", 5), pull_request: pr() })
    expect(event).toEqual(
      expect.objectContaining({ type: "reopened", actor: { providerUserId: "5", username: "frank" } })
    )
  })

  it("maps a synchronize to pushed, with the head sha and a compare link", () => {
    const [event] = events("pull_request", {
      action: "synchronize",
      before: "111",
      after: "abc",
      sender: user("grace", 6),
      pull_request: pr(),
    })
    expect(event).toEqual({
      type: "pushed",
      ref: REF,
      actor: { providerUserId: "6", username: "grace" },
      headSha: "abc",
      compareUrl: "https://github.com/Acme/API/compare/111...abc",
    })
  })

  it("falls back to the PR author when the sender is missing", () => {
    const [event] = events("pull_request", { action: "reopened", pull_request: pr() })
    expect(event?.actor.username).toBe("alice")
  })

  it("drops a push with no actor login at all", () => {
    expect(events("pull_request", { action: "synchronize", pull_request: pr({ user: { login: "" } }) })).toEqual([])
  })

  it("drops other actions", () => {
    expect(events("pull_request", { action: "opened", pull_request: pr() })).toEqual([])
    expect(events("pull_request", { action: "edited", pull_request: pr() })).toEqual([])
  })
})

describe("parseGithubWebhook — everything else", () => {
  it("drops an unknown event type (was defaulting to pr_comment)", () => {
    expect(events("push", { action: "created" })).toEqual([])
    expect(events("workflow_run", {})).toEqual([])
  })

  it("drops events whose actor is a bot", () => {
    expect(events("pull_request_review", review("approved", null, "submitted", "dependabot[bot]"))).toEqual([])
    expect(
      events("issue_comment", {
        ...comment("created", "renovate"),
        issue: { html_url: PR_URL, number: 7, pull_request: {} },
      })
    ).toEqual([])
  })

  it("lowercases repoPath and keeps the PR URL as GitHub spells it", () => {
    const [event] = events("pull_request_review", review("approved"))
    expect(event?.ref.repoPath).toBe("acme/api")
    expect(event?.ref.url).toBe(PR_URL)
  })

  it("carries the delivery id and the event id through", () => {
    const parsed = parse("pull_request_review", review("approved"), "delivery-42")
    expect(parsed.deliveryId).toBe("delivery-42")
    expect(parsed.providerEventId).toBe("7")
  })

  it("throws on a body that is not JSON, for the worker to drop", () => {
    expect(() =>
      parseGithubWebhook({ headers: { "x-github-event": "pull_request" }, rawBody: Buffer.from("not json") }, HOST)
    ).toThrow()
  })
})

describe("getGitHubEventId", () => {
  it("prefers the PR number over every other id", () => {
    expect(
      getGitHubEventId({ pull_request: { number: 7 }, issue: { number: 8 }, review: { id: 9 }, comment: { id: 10 } })
    ).toBe("7")
  })

  it("falls back to the issue number, then review id, then comment id", () => {
    expect(getGitHubEventId({ issue: { number: 8 }, review: { id: 9 }, comment: { id: 10 } })).toBe("8")
    expect(getGitHubEventId({ review: { id: 9 }, comment: { id: 10 } })).toBe("9")
    expect(getGitHubEventId({ comment: { id: 10 } })).toBe("10")
  })

  it("returns 'unknown' when no id-bearing field is present", () => {
    expect(getGitHubEventId({})).toBe("unknown")
  })

  it("returns the id as a string", () => {
    expect(getGitHubEventId({ pull_request: { number: 42 } })).toBe("42")
  })
})

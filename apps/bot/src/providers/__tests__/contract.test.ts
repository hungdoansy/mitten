import crypto from "node:crypto"
import { readFileSync } from "node:fs"
import path from "node:path"

import { createGithubAdapter } from "@/providers/github/adapter"
import { createGitlabAdapter } from "@/providers/gitlab/adapter"
import type { PrEvent, ProviderAdapter, RawRequest } from "@/providers/types"

jest.mock("@/utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

// Every adapter answers the same questions the same way: what a fixture means, whether a
// tampered delivery verifies, which links in a Slack message are its PRs, and that ignored
// events and bots produce nothing. Provider-specific mapping detail stays in each adapter's
// own tests; this suite is what a third adapter would have to pass.

const SECRET = "contract-secret"

/** The fields a contract assertion cares about; the rest is each adapter's own business. */
type EventShape = Pick<PrEvent, "type"> & { repoPath: string; number: number; actor: string }

interface AdapterCase {
  name: string
  adapter: ProviderAdapter
  fixtureDir: string
  /** A delivery of `body` as the provider would send it, correctly signed or tokened. */
  request(eventType: string, body: Buffer): RawRequest
  /** The same delivery with its signature or token broken. */
  tamper(req: RawRequest): RawRequest
  fixtures: Array<[file: string, expected: EventShape[]]>
  ignored: string[]
  bots: string[]
  link: { text: string; repoPath: string; number: number }
  trailing: string[]
  markup: string
  mixedCase: { text: string; repoPath: string }
  negative: string[]
  foreign: string
}

const githubSignature = (body: Buffer) => `sha256=${crypto.createHmac("sha256", SECRET).update(body).digest("hex")}`

const cases: AdapterCase[] = [
  {
    name: "github",
    adapter: createGithubAdapter({
      baseUrl: "https://github.com",
      apiUrl: "https://api.github.com",
      appId: "1",
      privateKey: "unused",
      webhookSecret: SECRET,
    }),
    fixtureDir: path.join(__dirname, "..", "github", "__tests__", "fixtures"),
    request: (eventType, body) => ({
      headers: { "x-github-event": eventType, "x-github-delivery": "d1", "x-hub-signature-256": githubSignature(body) },
      rawBody: body,
    }),
    tamper: (req) => ({ ...req, headers: { ...req.headers, "x-hub-signature-256": `sha256=${"0".repeat(64)}` } }),
    fixtures: [
      ["pr-synchronize.json", [{ type: "pushed", repoPath: "acme/api", number: 12, actor: "grace" }]],
      ["pr-merged.json", [{ type: "merged", repoPath: "acme/api", number: 12, actor: "bob" }]],
      ["pr-closed.json", [{ type: "closed", repoPath: "acme/api", number: 12, actor: "erin" }]],
      ["pr-reopened.json", [{ type: "reopened", repoPath: "acme/api", number: 12, actor: "frank" }]],
      ["review-approved.json", [{ type: "reviewed", repoPath: "acme/api", number: 12, actor: "octocat" }]],
      ["issue-comment.json", [{ type: "commented", repoPath: "acme/api", number: 12, actor: "octocat" }]],
      ["review-comment.json", [{ type: "commented", repoPath: "acme/api", number: 12, actor: "octocat" }]],
    ],
    ignored: ["pr-opened.json", "push.json"],
    bots: ["review-approved-bot.json"],
    link: { text: "please review https://github.com/acme/api/pull/12", repoPath: "acme/api", number: 12 },
    trailing: ["https://github.com/acme/api/pull/12/files", "https://github.com/acme/api/pull/12#discussion_r1"],
    markup: "<https://github.com/acme/api/pull/12|acme/api#12>",
    mixedCase: { text: "https://github.com/Acme/API/pull/12", repoPath: "acme/api" },
    negative: ["https://github.com/acme/api/issues/12", "https://github.com/acme/api"],
    foreign: "https://ghe.acme.io/acme/api/pull/12",
  },
  {
    name: "gitlab",
    // The docs' merge request examples live on gitlab.example.com.
    adapter: createGitlabAdapter({ baseUrl: "http://gitlab.example.com", token: "unused", webhookSecret: SECRET }),
    fixtureDir: path.join(__dirname, "..", "gitlab", "__tests__", "fixtures"),
    request: (eventType, body) => ({
      headers: { "x-gitlab-event": eventType, "x-gitlab-token": SECRET, "x-gitlab-event-uuid": "u1" },
      rawBody: body,
    }),
    tamper: (req) => ({ ...req, headers: { ...req.headers, "x-gitlab-token": "not-the-secret" } }),
    fixtures: [
      [
        "mr-update-push.json",
        [{ type: "pushed", repoPath: "flightjs/flight-management", number: 16, actor: "agarcia" }],
      ],
      ["mr-merge.json", [{ type: "merged", repoPath: "flightjs/flight-management", number: 16, actor: "agarcia" }]],
      ["mr-close.json", [{ type: "closed", repoPath: "flightjs/flight-management", number: 16, actor: "agarcia" }]],
      ["mr-reopen.json", [{ type: "reopened", repoPath: "flightjs/flight-management", number: 16, actor: "agarcia" }]],
      [
        "mr-approval.json",
        [{ type: "reviewed", repoPath: "flightjs/flight-management", number: 16, actor: "agarcia" }],
      ],
      [
        "mr-unapproval.json",
        [{ type: "reviewed", repoPath: "flightjs/flight-management", number: 16, actor: "agarcia" }],
      ],
      [
        "mr-approved.json",
        [{ type: "reviewed", repoPath: "flightjs/flight-management", number: 16, actor: "agarcia" }],
      ],
      [
        "mr-update-request-changes.json",
        [{ type: "reviewed", repoPath: "flightjs/flight-management", number: 16, actor: "agarcia" }],
      ],
    ],
    ignored: ["mr-open.json", "mr-update-title.json", "mr-unapproval-system.json", "note-issue.json"],
    bots: [],
    link: {
      text: "please review http://gitlab.example.com/platform/backend/api/-/merge_requests/12",
      repoPath: "platform/backend/api",
      number: 12,
    },
    trailing: [
      "http://gitlab.example.com/platform/backend/api/-/merge_requests/12/diffs",
      "http://gitlab.example.com/platform/backend/api/-/merge_requests/12#note_1",
    ],
    markup: "<http://gitlab.example.com/platform/backend/api/-/merge_requests/12|platform/backend/api!12>",
    mixedCase: {
      text: "http://gitlab.example.com/Platform/Backend/API/-/merge_requests/12",
      repoPath: "platform/backend/api",
    },
    negative: [
      "http://gitlab.example.com/platform/api/-/issues/12",
      "http://gitlab.example.com/project/-/merge_requests/12",
    ],
    foreign: "https://gitlab.com/platform/backend/api/-/merge_requests/12",
  },
]

function shape(event: PrEvent): EventShape {
  return { type: event.type, repoPath: event.ref.repoPath, number: event.ref.number, actor: event.actor.username }
}

describe.each(cases)("$name adapter contract", (c) => {
  const load = (file: string) => {
    const raw = readFileSync(path.join(c.fixtureDir, file))
    return c.request(JSON.parse(raw.toString("utf8"))._event, raw)
  }

  it.each(c.fixtures)("parses %s", (file, expected) => {
    expect(c.adapter.parseWebhook(load(file)).events.map(shape)).toEqual(expected)
  })

  it.each(c.fixtures.map(([file]) => file))("tags %s with this adapter's kind and host", (file) => {
    for (const event of c.adapter.parseWebhook(load(file)).events) {
      expect(event.ref.kind).toBe(c.name)
      expect(event.ref.host).toBe(c.adapter.host)
    }
  })

  // The route enqueues only parseHeaders, so the worker must parse from those alone.
  it.each(c.fixtures)("parses %s from only its declared parseHeaders", (file, expected) => {
    const req = load(file)
    const headers = Object.fromEntries(c.adapter.parseHeaders.map((name) => [name, req.headers[name]]))
    expect(c.adapter.parseWebhook({ headers, rawBody: req.rawBody }).events.map(shape)).toEqual(expected)
    expect(Object.values(headers).every((v) => v !== undefined)).toBe(true)
  })

  it("verifies a correctly signed delivery and rejects a tampered one", () => {
    const req = load(c.fixtures[0]![0])
    expect(c.adapter.verifyWebhook(req)).toBe(true)
    expect(c.adapter.verifyWebhook(c.tamper(req))).toBe(false)
  })

  it.each(c.ignored)("ignores %s", (file) => {
    expect(c.adapter.parseWebhook(load(file)).events).toEqual([])
  })

  if (c.bots.length > 0) {
    it.each(c.bots)("ignores the bot actor in %s", (file) => {
      expect(c.adapter.parseWebhook(load(file)).events).toEqual([])
    })
  }

  it("finds its link in a Slack message", () => {
    expect(c.adapter.matchUrls(c.link.text)).toEqual([
      expect.objectContaining({ kind: c.name, repoPath: c.link.repoPath, number: c.link.number }),
    ])
  })

  it.each([...c.trailing, c.markup])("strips the trailing part of %s", (text) => {
    expect(c.adapter.matchUrls(text).map((ref) => ref.number)).toEqual([c.link.number])
  })

  it("lowercases repoPath for a mixed-case link", () => {
    expect(c.adapter.matchUrls(c.mixedCase.text)[0]?.repoPath).toBe(c.mixedCase.repoPath)
  })

  it.each([...c.negative, c.foreign])("finds nothing in %s", (text) => {
    expect(c.adapter.matchUrls(text)).toEqual([])
  })
})

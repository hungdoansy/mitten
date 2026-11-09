const mockPrisma = {
  pRTracking: { count: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
  accountLink: { findFirst: jest.fn() },
}
jest.mock("@/database/prisma", () => ({ prismaClient: mockPrisma }))
jest.mock("@/services/cache", () => ({ cacheService: { onPRTrackingChanged: jest.fn() } }))
jest.mock("@/services/outbox", () => ({ enqueueNotice: jest.fn() }))
const mockLinking = {
  startLink: jest.fn(),
  unlink: jest.fn(),
  linkableProviders: jest.fn(),
  linkedAccounts: jest.fn(),
}
jest.mock("@/services/linking", () => mockLinking)
jest.mock("@/providers/registry", () => ({
  enabledAdapters: () => [{ kind: "github" }, { kind: "gitlab" }],
}))
const mockUntrackLimit = jest.fn()
jest.mock("@/services/access", () => ({ untrackLimit: (...a: unknown[]) => mockUntrackLimit(...a) }))
const mockNoteUser = jest.fn()
jest.mock("@/services/slack-users", () => ({
  noteUser: (...a: unknown[]) => mockNoteUser(...a),
  recordActivity: jest.fn(),
}))
jest.mock("@/utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

import type { WebClient } from "@slack/web-api"

import { dispatch, helpLines, helpText, type Invocation, parseInvocationText, VERBS } from "@/services/slack/commands"

const client = {
  conversations: { info: jest.fn() },
  chat: { postMessage: jest.fn(), postEphemeral: jest.fn() },
} as unknown as WebClient & {
  conversations: { info: jest.Mock }
  chat: { postMessage: jest.Mock }
}

function inv(args: string[], extra: Partial<Invocation> = {}): Invocation {
  return { source: "slash", slackUserId: "U1", channelId: "C1", args, ...extra }
}

beforeEach(() => {
  mockUntrackLimit.mockReset().mockResolvedValue({})
  mockPrisma.pRTracking.findMany.mockReset().mockResolvedValue([])
  mockPrisma.pRTracking.count.mockReset().mockResolvedValue(0)
  mockPrisma.accountLink.findFirst.mockReset().mockResolvedValue(null)
  mockLinking.startLink.mockReset().mockResolvedValue("https://github.com/login/oauth/authorize?state=s")
  mockLinking.unlink.mockReset().mockResolvedValue("revoked")
  mockLinking.linkableProviders.mockReset().mockReturnValue(["github"])
  mockLinking.linkedAccounts.mockReset().mockResolvedValue(new Map())
  client.conversations.info.mockReset().mockResolvedValue({ channel: { is_member: true } })
})

describe("parseInvocationText", () => {
  it("splits a slash command's text on whitespace", () => {
    expect(parseInvocationText("link github")).toEqual(["link", "github"])
  })

  it("strips a leading bot mention, extra spaces and a trailing newline", () => {
    expect(parseInvocationText("<@U_BOT>   status  \n", "U_BOT")).toEqual(["status"])
  })

  it("strips the mention even with no space after it", () => {
    expect(parseInvocationText("<@U_BOT>help", "U_BOT")).toEqual(["help"])
  })

  it("keeps a mention of someone else", () => {
    expect(parseInvocationText("<@U_OTHER> help", "U_BOT")).toEqual(["<@U_OTHER>", "help"])
  })

  it("returns no tokens for a bare mention or empty text", () => {
    expect(parseInvocationText("<@U_BOT>", "U_BOT")).toEqual([])
    expect(parseInvocationText("   ")).toEqual([])
  })
})

describe("helpLines", () => {
  it("has one line per verb, each naming the verb's usage", () => {
    const lines = helpLines()
    expect(lines).toHaveLength(VERBS.length)
    for (const verb of VERBS) {
      expect(lines.some((line) => line.includes(`/mitten ${verb.usage}`))).toBe(true)
    }
  })
})

describe("dispatch", () => {
  it("answers no verb with help", async () => {
    expect((await dispatch(inv([]), client)).text).toBe(helpText())
  })

  it("answers an unknown verb with help", async () => {
    expect((await dispatch(inv(["frobnicate"]), client)).text).toBe(helpText())
  })

  it("matches verbs case-insensitively", async () => {
    expect((await dispatch(inv(["HELP"]), client)).text).toBe(helpText())
  })

  it("explains untrack when run outside a thread, touching nothing", async () => {
    const reply = await dispatch(inv(["untrack"]), client)
    expect(reply.text).toContain("inside the thread")
    expect(mockPrisma.pRTracking.findMany).not.toHaveBeenCalled()
  })

  it("says so when untrack runs in a thread with nothing tracked", async () => {
    const reply = await dispatch(inv(["untrack"], { source: "mention", threadTs: "111.1" }), client)
    expect(reply.text).toBe("No PR is being tracked in this thread.")
    expect(client.chat.postMessage).not.toHaveBeenCalled()
  })

  it("only stops the caller's own PRs in a channel mitten is off in, and says why when there are none", async () => {
    mockUntrackLimit.mockResolvedValueOnce({ createdBy: "U1", why: "channel_off" })
    mockPrisma.pRTracking.findMany.mockResolvedValueOnce([])
    const reply = await dispatch(inv(["untrack"], { source: "mention", threadTs: "111.1" }), client)
    expect(mockPrisma.pRTracking.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ createdByUserId: "U1" }) })
    )
    expect(reply.text).toBe("mitten is off in this channel. You can only stop PRs you started.")
  })

  it("tells someone tracking is off for why only their own PRs could be stopped", async () => {
    mockUntrackLimit.mockResolvedValueOnce({ createdBy: "U1", why: "person_off" })
    const reply = await dispatch(inv(["untrack"], { source: "mention", threadTs: "111.1" }), client)
    expect(reply.text).toBe("Tracking is off for you. You can only stop PRs you started.")
  })

  it("records a command on the person's activity, but not untrack, which records what it stopped", async () => {
    await dispatch(inv(["help"]), client)
    expect(mockNoteUser).toHaveBeenCalledWith(
      client,
      expect.any(String),
      "COMMAND",
      expect.objectContaining({ detail: "help" })
    )
    mockNoteUser.mockClear()
    await dispatch(inv(["untrack"], { source: "mention", threadTs: "111.1" }), client)
    expect(mockNoteUser).not.toHaveBeenCalled()
  })

  it("rejects linking a provider it does not know", async () => {
    const reply = await dispatch(inv(["link", "bitbucket"]), client)
    expect(reply.text).toContain("can't link `bitbucket`")
  })

  it("returns the OAuth link for link github", async () => {
    const reply = await dispatch(inv(["link", "GitHub"]), client)
    expect(mockLinking.startLink).toHaveBeenCalledWith("github", "U1")
    expect(reply.text).toContain("https://github.com/login/oauth/authorize")
    expect(reply.text).toContain("Connect your GitHub account")
  })

  it("says linking isn't configured for an enabled provider without OAuth", async () => {
    mockLinking.startLink.mockResolvedValue(null)
    const reply = await dispatch(inv(["link", "gitlab"]), client)
    expect(reply.text).toBe("Linking isn't configured for GitLab here.")
  })

  it("unlinks the named provider", async () => {
    const reply = await dispatch(inv(["unlink", "github"]), client)
    expect(mockLinking.unlink).toHaveBeenCalledWith("github", "U1")
    expect(reply.text).toBe("Your GitHub account is disconnected.")
  })

  it("does not try to unlink a provider without linking", async () => {
    const reply = await dispatch(inv(["unlink", "gitlab"]), client)
    expect(mockLinking.unlink).not.toHaveBeenCalled()
    expect(reply.text).toBe("Linking isn't configured for GitLab here.")
  })

  it("reports the tracked count, every enabled provider and each link state in status", async () => {
    mockPrisma.pRTracking.count.mockResolvedValue(3)
    mockLinking.linkedAccounts.mockResolvedValue(new Map([["github", { username: "hung" }]]))
    const reply = await dispatch(inv(["status"]), client)
    expect(reply.text).toContain("Tracked PRs here: 3")
    expect(reply.text).toContain("Providers enabled: GitHub, GitLab")
    expect(reply.text).toContain("Your GitHub account: linked as @hung")
    expect(reply.text).toContain("Your GitLab account: linking isn't configured here")
  })

  it("still answers status when the membership lookup fails", async () => {
    client.conversations.info.mockRejectedValue(new Error("channel_not_found"))
    const reply = await dispatch(inv(["status"]), client)
    expect(reply.text).toContain("Could not check")
  })
})

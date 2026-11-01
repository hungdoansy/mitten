const mockFindUnique = jest.fn()
const mockFindMany = jest.fn()
jest.mock("@/database/prisma", () => ({
  prismaClient: { accountLink: { findUnique: mockFindUnique, findMany: mockFindMany } },
}))
jest.mock("@/utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

const mockUsersInfo = jest.fn()
jest.mock("@/services/slack", () => ({ slackService: { getClient: () => ({ users: { info: mockUsersInfo } }) } }))

import { resolveActor, resolveLinkedSlackMention, resolveMentionedUsers } from "@/services/mentions"

describe("resolveActor", () => {
  beforeEach(() => {
    mockFindUnique.mockReset()
    mockUsersInfo.mockReset().mockResolvedValue({
      user: {
        name: "alice.w",
        real_name: "Alice W",
        profile: { display_name: "alice", image_72: "https://img/a.png" },
      },
    })
  })

  it("mentions a linked actor and posts as them, looked up by provider, host and host user id", async () => {
    mockFindUnique.mockResolvedValue({ slackUserId: "U1" })
    await expect(resolveActor("gitlab", "gitlab.acme.io", "42", "alice")).resolves.toEqual({
      mention: "<@U1>",
      slackUserId: "U1",
      sender: { username: "alice", iconUrl: "https://img/a.png" },
    })
    expect(mockFindUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { provider_host_providerUserId: { provider: "GITLAB", host: "gitlab.acme.io", providerUserId: "42" } },
      })
    )
    expect(mockUsersInfo).toHaveBeenCalledWith({ user: "U1" })
  })

  it("falls back to the real name when the Slack profile has no display name", async () => {
    mockFindUnique.mockResolvedValue({ slackUserId: "U1" })
    mockUsersInfo.mockResolvedValue({ user: { name: "alice.w", real_name: "Alice W", profile: { display_name: "" } } })
    await expect(resolveActor("github", "github.com", "1", "alice")).resolves.toEqual({
      mention: "<@U1>",
      slackUserId: "U1",
      sender: { username: "Alice W", iconUrl: undefined },
    })
  })

  it("keeps the mention but drops the sender when the Slack profile cannot be read", async () => {
    mockFindUnique.mockResolvedValue({ slackUserId: "U1" })
    mockUsersInfo.mockRejectedValue(new Error("user_not_found"))
    await expect(resolveActor("github", "github.com", "1", "alice")).resolves.toEqual({
      mention: "<@U1>",
      slackUserId: "U1",
    })
  })

  it("writes an unlinked actor as a plain, escaped username — never a Slack mention", async () => {
    mockFindUnique.mockResolvedValue(null)
    await expect(resolveActor("github", "github.com", "1", "evil<!channel>")).resolves.toEqual({
      mention: "@evil&lt;!channel&gt;",
    })
    expect(mockUsersInfo).not.toHaveBeenCalled()
  })

  it("falls back to the plain username when the lookup fails", async () => {
    mockFindUnique.mockRejectedValue(new Error("db down"))
    await expect(resolveActor("github", "github.com", "1", "octocat")).resolves.toEqual({ mention: "@octocat" })
  })

  it("skips the lookup for an actor with no host user id", async () => {
    await expect(resolveActor("github", "github.com", "", "octocat")).resolves.toEqual({ mention: "@octocat" })
    expect(mockFindUnique).not.toHaveBeenCalled()
  })
})

describe("resolveLinkedSlackMention", () => {
  beforeEach(() => mockFindUnique.mockReset())

  it("mentions a linked user", async () => {
    mockFindUnique.mockResolvedValue({ slackUserId: "U9" })
    await expect(resolveLinkedSlackMention("github", "github.com", "2")).resolves.toBe("<@U9>")
  })

  it.each([
    ["unlinked", () => mockFindUnique.mockResolvedValue(null)],
    ["a failed lookup", () => mockFindUnique.mockRejectedValue(new Error("db down"))],
  ])("answers null for %s, so nobody unlinked is named", async (_case, arrange) => {
    arrange()
    await expect(resolveLinkedSlackMention("github", "github.com", "2")).resolves.toBeNull()
  })
})

describe("resolveMentionedUsers", () => {
  beforeEach(() => mockFindMany.mockReset())

  it("tags each linked username, keyed without case", async () => {
    mockFindMany.mockResolvedValue([{ username: "Alice", slackUserId: "U1" }])

    const tags = await resolveMentionedUsers("github", "github.com", ["alice", "bob"])

    expect(mockFindMany).toHaveBeenCalledWith({
      where: { provider: "GITHUB", host: "github.com", username: { in: ["alice", "bob"], mode: "insensitive" } },
      select: { username: true, slackUserId: true },
    })
    expect(tags).toEqual(new Map([["alice", "<@U1>"]]))
  })

  it("asks nothing when the comment mentions nobody", async () => {
    expect(await resolveMentionedUsers("github", "github.com", [])).toEqual(new Map())
    expect(mockFindMany).not.toHaveBeenCalled()
  })

  it("tags nobody rather than failing the post when the lookup fails", async () => {
    mockFindMany.mockRejectedValue(new Error("db down"))
    expect(await resolveMentionedUsers("github", "github.com", ["alice"])).toEqual(new Map())
  })
})

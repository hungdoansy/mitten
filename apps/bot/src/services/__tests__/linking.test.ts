const mockPrisma = {
  accountLink: {
    upsert: jest.fn(),
    findUnique: jest.fn(),
    delete: jest.fn(),
    findMany: jest.fn(),
    deleteMany: jest.fn(),
  },
  $transaction: jest.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
}
jest.mock("@/database/prisma", () => ({ prismaClient: mockPrisma }))

const mockRedis = {
  set: jest.fn<Promise<boolean>, [string, string, number?]>(),
  getDelStrict: jest.fn<Promise<string | null>, [string]>(),
}
jest.mock("@/services/redis", () => ({ redisService: mockRedis }))

const mockUsersInfo = jest.fn()
jest.mock("@/services/slack", () => ({ slackService: { getClient: () => ({ users: { info: mockUsersInfo } }) } }))
jest.mock("@/utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

const mockOAuth = { authorizeUrl: jest.fn(), exchange: jest.fn(), revoke: jest.fn() }
const mockAdapters: Array<{ kind: string; host: string; oauth?: typeof mockOAuth }> = []
jest.mock("@/providers/registry", () => ({
  enabledAdapters: () => mockAdapters,
  adapterFor: (kind: string) => mockAdapters.find((adapter) => adapter.kind === kind),
}))

import {
  beginLink,
  cancelLink,
  confirmLink,
  consumeOAuthState,
  linkableProviders,
  linkedAccounts,
  startLink,
  unlink,
} from "@/services/linking"
import { decryptToken, encryptToken } from "@/utils/crypto"

const WHERE = { slackUserId_provider_host: { slackUserId: "U1", provider: "GITHUB", host: "github.com" } }

beforeEach(() => {
  mockAdapters.splice(
    0,
    mockAdapters.length,
    { kind: "github", host: "github.com", oauth: mockOAuth },
    { kind: "gitlab", host: "gitlab.com" }
  )
  for (const fn of Object.values(mockOAuth)) fn.mockReset()
  for (const fn of Object.values(mockPrisma.accountLink)) fn.mockReset()
  mockRedis.set.mockReset().mockResolvedValue(true)
  mockRedis.getDelStrict.mockReset()
  mockUsersInfo.mockReset().mockResolvedValue({ user: { team_id: "T1", real_name: "Ursula" } })
  mockPrisma.accountLink.deleteMany.mockResolvedValue({ count: 0 })
})

describe("linkableProviders", () => {
  it("lists only enabled providers whose adapter offers OAuth", () => {
    expect(linkableProviders()).toEqual(["github"])
  })
})

describe("startLink", () => {
  it("binds a random single-use nonce to the user and provider, then asks the adapter for the URL", async () => {
    mockOAuth.authorizeUrl.mockImplementation(
      (state: string) => `https://github.com/login/oauth/authorize?state=${state}`
    )

    const url = await startLink("github", "U_VICTIM")

    const [key, value, ttl] = mockRedis.set.mock.calls[0]!
    const nonce = key.replace("oauth_state:", "")
    expect(nonce).toMatch(/^[0-9a-f]{64}$/)
    expect(nonce).not.toContain("U_VICTIM")
    expect(JSON.parse(value)).toEqual({ slackUserId: "U_VICTIM", provider: "github" })
    expect(ttl).toBe(600)
    expect(url).toContain(`state=${nonce}`)
  })

  it("answers null for a provider without OAuth, storing nothing", async () => {
    await expect(startLink("gitlab", "U1")).resolves.toBeNull()
    expect(mockRedis.set).not.toHaveBeenCalled()
  })

  it("fails closed when the state cannot be stored", async () => {
    mockRedis.set.mockResolvedValue(false)
    await expect(startLink("github", "U1")).rejects.toThrow(/persist/i)
  })
})

describe("consumeOAuthState", () => {
  const state = (provider: string) => JSON.stringify({ slackUserId: "U_REAL", provider })

  it("atomically reads and deletes the nonce, returning the Slack user", async () => {
    mockRedis.getDelStrict.mockResolvedValue(state("github"))
    await expect(consumeOAuthState("n1", "github")).resolves.toBe("U_REAL")
    expect(mockRedis.getDelStrict).toHaveBeenCalledWith("oauth_state:n1")
  })

  it("refuses a state minted for another provider's callback", async () => {
    mockRedis.getDelStrict.mockResolvedValue(state("gitlab"))
    await expect(consumeOAuthState("n1", "github")).resolves.toBeNull()
  })

  it("returns null for an unknown, expired or malformed state", async () => {
    mockRedis.getDelStrict.mockResolvedValue(null)
    await expect(consumeOAuthState("n1", "github")).resolves.toBeNull()
    mockRedis.getDelStrict.mockResolvedValue("U_REAL")
    await expect(consumeOAuthState("n1", "github")).resolves.toBeNull()
  })

  it("propagates a Redis outage so the callback fails closed", async () => {
    mockRedis.getDelStrict.mockRejectedValue(new Error("redis down"))
    await expect(consumeOAuthState("n1", "github")).rejects.toThrow("redis down")
  })
})

describe("beginLink, confirmLink, cancelLink", () => {
  /** What beginLink put in Redis, served back once by getDelStrict. */
  const begin = async () => {
    mockOAuth.exchange.mockResolvedValue({ providerUserId: "7", username: "octocat", accessToken: "gho_tok" })
    const pending = await beginLink("github", "code-1", "U1")
    const [key, value] = mockRedis.set.mock.calls[0]!
    mockRedis.getDelStrict.mockImplementation(async (k) => (k === key ? value : null))
    return pending
  }

  it("holds the identity unsaved, with the token encrypted, and names the Slack user", async () => {
    const pending = await begin()
    expect(pending).toEqual({
      pendingId: expect.stringMatching(/^[0-9a-f]{64}$/),
      username: "octocat",
      slackUserId: "U1",
      slackName: "Ursula",
    })
    expect(mockPrisma.accountLink.upsert).not.toHaveBeenCalled()
    const [key, value, ttl] = mockRedis.set.mock.calls[0]!
    expect(key).toBe(`link_pending:${pending.pendingId}`)
    expect(value).not.toContain("gho_tok")
    expect(ttl).toBe(600)
  })

  it("stores the link on confirm, under the provider and host", async () => {
    const pending = await begin()
    await expect(confirmLink("github", pending.pendingId)).resolves.toEqual({ slackUserId: "U1", username: "octocat" })
    const { where, create, update } = mockPrisma.accountLink.upsert.mock.calls[0][0]
    expect(where).toEqual(WHERE)
    expect(create).toEqual(
      expect.objectContaining({ slackTeamId: "T1", provider: "GITHUB", host: "github.com", username: "octocat" })
    )
    expect(decryptToken(update.accessToken)).toBe("gho_tok")
  })

  it("takes the host account back from any other Slack user who holds it", async () => {
    const pending = await begin()
    await confirmLink("github", pending.pendingId)
    expect(mockPrisma.accountLink.deleteMany).toHaveBeenCalledWith({
      where: { provider: "GITHUB", host: "github.com", providerUserId: "7", NOT: { slackUserId: "U1" } },
    })
  })

  it("confirms once only, and never for another provider or a malformed id", async () => {
    const pending = await begin()
    await expect(confirmLink("gitlab", pending.pendingId)).resolves.toBeNull()
    await expect(confirmLink("github", "../x")).resolves.toBeNull()
    mockRedis.getDelStrict.mockResolvedValue(null)
    await expect(confirmLink("github", pending.pendingId)).resolves.toBeNull()
    expect(mockPrisma.accountLink.upsert).not.toHaveBeenCalled()
  })

  it("revokes the token on cancel, storing nothing", async () => {
    const pending = await begin()
    await cancelLink("github", pending.pendingId)
    expect(mockOAuth.revoke).toHaveBeenCalledWith("gho_tok")
    expect(mockPrisma.accountLink.upsert).not.toHaveBeenCalled()
  })

  it("throws when the exchange fails, holding nothing", async () => {
    mockOAuth.exchange.mockRejectedValue(new Error("bad code"))
    await expect(beginLink("github", "bad", "U1")).rejects.toThrow("bad code")
    expect(mockRedis.set).not.toHaveBeenCalled()
  })
})

describe("unlink", () => {
  const link = { username: "octocat", accessToken: encryptToken("gho_secret") }

  it("revokes the decrypted token at the host, then deletes the row", async () => {
    mockPrisma.accountLink.findUnique.mockResolvedValue(link)
    const order: string[] = []
    mockOAuth.revoke.mockImplementation(async () => void order.push("revoke"))
    mockPrisma.accountLink.delete.mockImplementation(async () => void order.push("delete"))

    await expect(unlink("github", "U1")).resolves.toBe("revoked")
    expect(mockOAuth.revoke).toHaveBeenCalledWith("gho_secret")
    expect(mockPrisma.accountLink.delete).toHaveBeenCalledWith({ where: WHERE })
    expect(order).toEqual(["revoke", "delete"])
  })

  it("still disconnects locally when the host rejects the revocation", async () => {
    mockPrisma.accountLink.findUnique.mockResolvedValue(link)
    mockOAuth.revoke.mockRejectedValue(new Error("401"))
    await expect(unlink("github", "U1")).resolves.toBe("revoked")
    expect(mockPrisma.accountLink.delete).toHaveBeenCalled()
  })

  it("reports already_disconnected when there is no link", async () => {
    mockPrisma.accountLink.findUnique.mockResolvedValue(null)
    await expect(unlink("github", "U1")).resolves.toBe("already_disconnected")
    expect(mockOAuth.revoke).not.toHaveBeenCalled()
  })

  it("reports already_disconnected when a concurrent unlink deleted the row first (P2025)", async () => {
    mockPrisma.accountLink.findUnique.mockResolvedValue(link)
    mockPrisma.accountLink.delete.mockRejectedValue(Object.assign(new Error("gone"), { code: "P2025" }))
    await expect(unlink("github", "U1")).resolves.toBe("already_disconnected")
  })

  it("reports failed on an unexpected database error, so the user is not told it worked", async () => {
    mockPrisma.accountLink.findUnique.mockRejectedValue(new Error("pool exhausted"))
    await expect(unlink("github", "U1")).resolves.toBe("failed")
  })
})

describe("linkedAccounts", () => {
  it("keeps only links on the hosts this deployment serves", async () => {
    mockPrisma.accountLink.findMany.mockResolvedValue([
      { provider: "GITHUB", host: "github.com", username: "octocat", createdAt: new Date(0) },
      { provider: "GITLAB", host: "gitlab.old.io", username: "bea", createdAt: new Date(0) },
    ])
    const accounts = await linkedAccounts("U1")
    expect([...accounts.keys()]).toEqual(["github"])
  })
})

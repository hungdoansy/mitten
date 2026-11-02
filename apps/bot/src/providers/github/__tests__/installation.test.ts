import { generateKeyPairSync } from "node:crypto"

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 })
jest.mock("@/config", () => ({
  config: {
    providers: {
      github: {
        appId: "1",
        privateKey: privateKey.export({ type: "pkcs1", format: "pem" }).toString(),
        apiUrl: "https://api.github.com",
      },
    },
  },
}))
const store = new Map<string, string>()
jest.mock("@/services/redis", () => ({
  redisService: {
    get: jest.fn(async (key: string) => store.get(key) ?? null),
    set: jest.fn(async (key: string, value: string) => (store.set(key, value), true)),
  },
}))
jest.mock("@/utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

import { getGitHubAppInstallationToken } from "@/providers/github/api"

const reply = (status: number, body: unknown = {}) => ({
  ok: status < 300,
  status,
  json: async () => body,
  text: async () => JSON.stringify(body),
})

describe("getGitHubAppInstallationToken", () => {
  let fetchMock: jest.Mock

  beforeEach(() => {
    store.clear()
    fetchMock = jest.fn()
    global.fetch = fetchMock as unknown as typeof fetch
  })

  it("remembers an owner the App is not installed on, so the next link costs no lookups", async () => {
    fetchMock.mockResolvedValue(reply(404))
    await expect(getGitHubAppInstallationToken("stranger")).resolves.toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(2)

    await expect(getGitHubAppInstallationToken("stranger")).resolves.toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("does not remember a GitHub outage", async () => {
    fetchMock.mockResolvedValue(reply(502))
    await getGitHubAppInstallationToken("acme")
    await getGitHubAppInstallationToken("acme")
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })
})

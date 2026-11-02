// dotenv is mocked so a developer's local .env cannot repopulate a var this
// suite deliberately deletes — otherwise these pass locally and fail in CI.
jest.mock("dotenv", () => ({ __esModule: true, default: { config: jest.fn() } }))

import type * as ConfigModule from "@/config"

/** Load a fresh copy of the config module against the current environment. */
function loadConfig(): typeof ConfigModule {
  let loaded: typeof ConfigModule | undefined
  jest.isolateModules(() => {
    loaded = require("@/config") as typeof ConfigModule
  })
  return loaded!
}

describe("config secret validation", () => {
  const snapshot = { ...process.env }

  // Mutate in place rather than reassigning process.env — it is a native object
  // with custom getters, and replacing it leaks into later suites.
  afterEach(() => {
    for (const key of Object.keys(process.env)) {
      if (!(key in snapshot)) delete process.env[key]
    }
    Object.assign(process.env, snapshot)
  })

  // These two secrets have no fallback value, so a missing one must fail the
  // boot rather than silently define insecure behavior.
  it.each(["GITHUB_WEBHOOK_SECRET", "ENCRYPTION_KEY"])("throws when %s is missing", (varName) => {
    delete process.env[varName]

    expect(loadConfig).toThrow(new RegExp(varName))
  })

  it("reads the webhook secret and encryption key straight from the env", () => {
    process.env.GITHUB_WEBHOOK_SECRET = "hook-secret-from-env"
    process.env.ENCRYPTION_KEY = "key-from-env-0123456789abcdef0123"

    const { config } = loadConfig()

    expect(config.providers.github?.webhookSecret).toBe("hook-secret-from-env")
    expect(config.app.encryptionKey).toBe("key-from-env-0123456789abcdef0123")
  })
})

// No-op dotenv: the real one would refill a deleted var from the developer's own `.env`, and a
// test about a missing variable would then pass or fail for reasons outside the code.
jest.mock("dotenv", () => ({ __esModule: true, default: { config: jest.fn() } }))

/** `@/config` validates on import, so each check loads a fresh copy against the doctored env. */
function loadConfig(): void {
  jest.isolateModules(() => {
    require("@/config")
  })
}

const envAtStart = { ...process.env }

// Edit `process.env` in place. It is a special object whose writes reach the real environment;
// swapping in a plain object would lose that for every later test in this worker.
function restoreEnv(): void {
  for (const key of Object.keys(process.env).filter((key) => !(key in envAtStart))) {
    delete process.env[key]
  }
  Object.assign(process.env, envAtStart)
}

afterEach(() => {
  restoreEnv()
  jest.resetModules()
})

describe("env vars checked at boot", () => {
  // Control case: if the doctored env never reached the check, every other test here would pass.
  it("names SLACK_SIGNING_SECRET when it is absent", () => {
    delete process.env.SLACK_SIGNING_SECRET
    expect(loadConfig).toThrow(/SLACK_SIGNING_SECRET/)
  })

  // Slack arrives over HTTP through ExpressReceiver; Socket Mode's app token was demanded at boot
  // yet never used, which left every environment rotating a dead secret.
  it("does not ask for SLACK_APP_TOKEN", () => {
    delete process.env.SLACK_APP_TOKEN
    expect(loadConfig).not.toThrow()
  })

  // The bypass flags were removed; a stale one in a local `.env` must not waive the store again.
  it.each([
    { flag: "DEV_BYPASS_DB", store: "DATABASE_URL" },
    { flag: "DEV_BYPASS_REDIS", store: "REDIS_URL" },
  ])("still demands $store when the retired $flag is set", ({ flag, store }) => {
    process.env[flag] = "true"
    delete process.env[store]
    expect(loadConfig).toThrow(new RegExp(store))
  })
})

import { config } from "@/lib/config"

// Every field is a getter, so these read process.env at access time rather than at
// import. That laziness is what lets `next build` collect page data without holding
// production secrets — and it is still fail-closed, just at use rather than at load.
const ORIGINAL = process.env

const COMPLETE = {
  BOT_URL: "http://bot:7060",
  CONSOLE_API_SECRET: "fedcba9876543210fedcba9876543210",
  SLACK_CLIENT_ID: "cid",
  SLACK_CLIENT_SECRET: "csecret",
  CONSOLE_SESSION_SECRET: "0123456789abcdef0123456789abcdef",
}

beforeEach(() => {
  process.env = { ...ORIGINAL, ...COMPLETE }
})

afterAll(() => {
  process.env = ORIGINAL
})

describe("console config", () => {
  const read: Record<string, () => unknown> = {
    BOT_URL: () => config.bot.url,
    CONSOLE_API_SECRET: () => config.bot.apiSecret,
    SLACK_CLIENT_ID: () => config.slack.clientId,
    SLACK_CLIENT_SECRET: () => config.slack.clientSecret,
    CONSOLE_SESSION_SECRET: () => config.session.secret,
  }

  it.each(Object.keys(COMPLETE))("fails closed when %s is absent", (name) => {
    // No field substitutes a default for a missing secret; reading it throws and
    // names the variable.
    delete process.env[name]
    expect(read[name]!).toThrow(new RegExp(name))
  })

  it("names the variable it is missing", () => {
    delete process.env.BOT_URL
    expect(() => config.bot.url).toThrow(/Missing required environment variable/)
  })

  it("rejects an empty value, not just an absent one", () => {
    process.env.CONSOLE_SESSION_SECRET = ""
    expect(() => config.session.secret).toThrow(/CONSOLE_SESSION_SECRET/)
  })

  it("refuses an API secret shorter than 32 characters", () => {
    process.env.CONSOLE_API_SECRET = "too-short"
    expect(() => config.bot.apiSecret).toThrow(/at least 32/)
  })

  it("drops a trailing slash from the bot's URL, so paths join cleanly", () => {
    process.env.BOT_URL = "http://bot:7060/"
    expect(config.bot.url).toBe("http://bot:7060")
  })

  it.each(["http://bot.example.com", "http://8.8.8.8:7060", "http://172.32.0.1"])(
    "refuses a plain-http BOT_URL on a public host: %s",
    (url) => {
      process.env.BOT_URL = url
      expect(() => config.bot.url).toThrow(/BOT_URL must be https/)
    }
  )

  it.each([
    "http://app:7060",
    "http://localhost:7060",
    "http://127.0.0.1:7060",
    "http://[::1]:7060",
    "http://10.0.0.5",
    "http://172.20.0.3:7060",
    "http://192.168.1.2",
    "https://bot.example.com",
  ])("accepts a BOT_URL that stays private or uses https: %s", (url) => {
    process.env.BOT_URL = url
    expect(config.bot.url).toBe(url)
  })

  it.each(["bot:7060", "ftp://bot:7060"])("refuses a BOT_URL that is not an http(s) URL: %s", (url) => {
    process.env.BOT_URL = url
    expect(() => config.bot.url).toThrow(/BOT_URL must be an http/)
  })

  it("trims the API secret, as the bot does, so the two sides sign with the same key", () => {
    process.env.CONSOLE_API_SECRET = " fedcba9876543210fedcba9876543210 \n"
    expect(config.bot.apiSecret).toBe("fedcba9876543210fedcba9876543210")
  })

  it("refuses a session secret shorter than 32 characters", () => {
    process.env.CONSOLE_SESSION_SECRET = "too-short"
    expect(() => config.session.secret).toThrow(/at least 32/)
  })

  it("marks cookies Secure unless running under next dev, whatever APP_ENV says", () => {
    // NODE_ENV is typed read-only, so swap the whole env object.
    process.env = { ...process.env, APP_ENV: "development", NODE_ENV: "production" }
    expect(config.secureCookies).toBe(true)
    process.env = { ...process.env, NODE_ENV: "development" }
    expect(config.secureCookies).toBe(false)
  })

  it("does not fall back to ENCRYPTION_KEY for the session secret", () => {
    // Reusing the bot's token-encryption key here would make a console compromise a
    // decryption of every stored provider token.
    delete process.env.CONSOLE_SESSION_SECRET
    process.env.ENCRYPTION_KEY = "the-bots-encryption-key"
    expect(() => config.session.secret).toThrow(/CONSOLE_SESSION_SECRET/)
  })

  it("defaults appEnv to development rather than assuming a tier", () => {
    delete process.env.APP_ENV
    expect(config.appEnv).toBe("development")
  })

  it("treats a blank APP_ENV as unset, so an empty value is not a surprise tier", () => {
    process.env.APP_ENV = "   "
    expect(config.appEnv).toBe("development")
  })

  it("carries an explicit APP_ENV through", () => {
    process.env.APP_ENV = "production"
    expect(config.appEnv).toBe("production")
  })

  it("reads the admin allowlist as a trimmed, lowercased list", () => {
    process.env.CONSOLE_ADMIN_EMAILS = " Admin@Example.com, ,ops@example.com "
    expect(config.adminEmails).toEqual(["admin@example.com", "ops@example.com"])
  })

  it("treats an unset allowlist as nobody, not everybody", () => {
    delete process.env.CONSOLE_ADMIN_EMAILS
    expect(config.adminEmails).toEqual([])
  })

  it("treats an unset SLACK_TEAM_ID as unconfigured", () => {
    delete process.env.SLACK_TEAM_ID
    expect(config.slack.teamId).toBe("")
  })

  it("bounds the session lifetime rather than leaving it open-ended", () => {
    const { maxAgeSeconds } = config.session
    expect(maxAgeSeconds).toBeGreaterThan(0)
    expect(maxAgeSeconds).toBeLessThanOrEqual(24 * 60 * 60)
  })
})

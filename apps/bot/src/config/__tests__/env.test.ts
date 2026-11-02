import { readEnv } from "@/config/env"

const COMPLETE = {
  SLACK_BOT_TOKEN: "xoxb-test",
  SLACK_SIGNING_SECRET: "signing",
  POSTGRES_USER: "u",
  POSTGRES_PASSWORD: "p",
  POSTGRES_DB: "d",
  DATABASE_URL: "postgresql://u:p@localhost:5432/d",
  REDIS_URL: "redis://localhost:6379",
}

function problems(env: Record<string, string | undefined>): string[] {
  return readEnv({ ...COMPLETE, ...env }).problems
}

describe("readEnv", () => {
  it("fills the defaults when only the required vars are set", () => {
    const { env } = readEnv(COMPLETE)
    expect(env).toMatchObject({
      PORT: 7060,
      NODE_ENV: "development",
      LOG_LEVEL: "info",
      BASE_URL: "http://localhost:7060",
      APP_VERSION: "dev",
      ENCRYPTION_KEY: "",
      CONSOLE_API_SECRET: "",
      CONSOLE_ADMIN_EMAILS: [],
    })
  })

  it("names every missing variable in one problem, counting an empty value as missing", () => {
    expect(problems({ SLACK_BOT_TOKEN: undefined, DATABASE_URL: "" })).toEqual([
      "Missing required environment variables: SLACK_BOT_TOKEN, DATABASE_URL",
    ])
  })

  it("reports a malformed value next to the missing ones, not instead of them", () => {
    expect(problems({ SLACK_SIGNING_SECRET: undefined, REDIS_URL: "localhost:6379" })).toEqual([
      "Missing required environment variables: SLACK_SIGNING_SECRET",
      "REDIS_URL must start with redis:// or rediss://",
    ])
  })

  it.each([
    ["PORT", "abc", "PORT must be a port number between 1 and 65535"],
    ["PORT", "70000", "PORT must be a port number between 1 and 65535"],
    ["LOG_LEVEL", "loud", "LOG_LEVEL must be one of error, warn, info, http, verbose, debug, silly"],
    ["BASE_URL", "ftp://example.com", "BASE_URL must be an http:// or https:// URL"],
    ["CONSOLE_API_SECRET", "too-short", "CONSOLE_API_SECRET must be at least 32 characters"],
    [
      "ENCRYPTION_KEY",
      "hunter2",
      "ENCRYPTION_KEY must be at least 32 characters; generate one with `openssl rand -hex 32`",
    ],
  ])("refuses %s=%s", (name, value, message) => {
    expect(problems({ [name]: value })).toEqual([message])
  })

  it("turns PORT into a number and the admin list into trimmed, lowercased emails", () => {
    const { env } = readEnv({ ...COMPLETE, PORT: "8080", CONSOLE_ADMIN_EMAILS: " A@x.com, ,b@x.com " })
    expect(env?.PORT).toBe(8080)
    expect(env?.CONSOLE_ADMIN_EMAILS).toEqual(["a@x.com", "b@x.com"])
  })

  it("treats a whitespace-only console secret as no console rather than a short secret", () => {
    const { env, problems } = readEnv({ ...COMPLETE, CONSOLE_API_SECRET: "   " })
    expect(problems).toEqual([])
    expect(env?.CONSOLE_API_SECRET).toBe("")
  })
})

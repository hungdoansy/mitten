import { readConfig } from "@/config"

const valid = {
  CONSOLE_API_SECRET: "s".repeat(32),
  MITTEN_ADMIN_EMAIL: "Admin@Example.com",
  MITTEN_ADMIN_SLACK_ID: "U0123ABCD",
}

describe("readConfig", () => {
  it("fills the defaults: the local bot, writes off", () => {
    const config = readConfig(valid)
    expect(config.MITTEN_BOT_URL).toBe("http://localhost:7060")
    expect(config.MITTEN_MCP_WRITES).toBe(false)
    expect(config.MITTEN_ADMIN_EMAIL).toBe("admin@example.com")
  })

  it("turns writes on only for on", () => {
    expect(readConfig({ ...valid, MITTEN_MCP_WRITES: "on" }).MITTEN_MCP_WRITES).toBe(true)
    expect(() => readConfig({ ...valid, MITTEN_MCP_WRITES: "yes" })).toThrow("MITTEN_MCP_WRITES must be on or off")
  })

  it("drops a trailing slash from the bot URL", () => {
    expect(readConfig({ ...valid, MITTEN_BOT_URL: "https://bot.example.com/" }).MITTEN_BOT_URL).toBe(
      "https://bot.example.com"
    )
  })

  it("names every missing value at once", () => {
    expect(() => readConfig({})).toThrow(
      /CONSOLE_API_SECRET is not set\n {2}MITTEN_ADMIN_EMAIL is not set\n {2}MITTEN_ADMIN_SLACK_ID is not set/
    )
  })

  it("refuses a short secret and a malformed Slack ID", () => {
    expect(() => readConfig({ ...valid, CONSOLE_API_SECRET: "short", MITTEN_ADMIN_SLACK_ID: "admin" })).toThrow(
      /CONSOLE_API_SECRET must be.*\n.*MITTEN_ADMIN_SLACK_ID must be a Slack member ID/
    )
  })
})

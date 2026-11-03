import { z } from "zod"

/**
 * The MCP server's single reader of `process.env`, like `apps/bot/src/config/index.ts`. The MCP
 * client that launches the server (Claude Code, Claude Desktop, Cursor) sets these in its config.
 */

const ENV = z.object({
  /** Where the bot listens; `/admin` is under it. Local by default, as in the setup guide. */
  MITTEN_BOT_URL: z
    .url({ protocol: /^https?$/, error: "must be an http:// or https:// URL" })
    .transform((url) => url.replace(/\/+$/, ""))
    .default("http://localhost:7060"),
  /** The bot's own value. Without it on the bot, `/admin` answers 404. */
  CONSOLE_API_SECRET: z.string().trim().min(32, { error: "must be the bot's CONSOLE_API_SECRET (32+ characters)" }),
  /** Who the server acts as: an address on the bot's CONSOLE_ADMIN_EMAILS. The audit log names it. */
  MITTEN_ADMIN_EMAIL: z.email({ error: "must be an email on the bot's CONSOLE_ADMIN_EMAILS" }).toLowerCase(),
  /** That admin's Slack member ID (U…), as the console's sign-in would give it. */
  MITTEN_ADMIN_SLACK_ID: z.string().regex(/^[UW][A-Z0-9]{2,}$/, "must be a Slack member ID such as U0123ABCD"),
  /** `on` adds the tools that change things: stop, pause, resume, switches, retries. */
  MITTEN_MCP_WRITES: z
    .enum(["on", "off"], { error: "must be on or off" })
    .default("off")
    .transform((value) => value === "on"),
})

export type McpConfig = z.output<typeof ENV>

/** Every problem at once, so one failed start names every gap. An empty string counts as unset. */
export function readConfig(env: Record<string, string | undefined>): McpConfig {
  const raw = Object.fromEntries(Object.keys(ENV.shape).map((name) => [name, env[name] || undefined]))
  const parsed = ENV.safeParse(raw)
  if (parsed.success) return parsed.data
  const problems = parsed.error.issues.map((issue) => {
    const name = String(issue.path[0])
    return raw[name] === undefined ? `${name} is not set` : `${name} ${issue.message}`
  })
  throw new Error(`mitten MCP server is not configured:\n  ${problems.join("\n  ")}`)
}

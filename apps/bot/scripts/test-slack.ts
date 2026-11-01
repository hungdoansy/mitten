/**
 * Chases a Slack channel_not_found from outside the bot: checks the token, looks the channel up,
 * then posts one message to it.
 *
 * Usage:
 *   CHANNEL=C0123456789 pnpm exec tsx scripts/test-slack.ts                  # uses .env
 *   CHANNEL=C0123456789 pnpm exec tsx scripts/test-slack.ts --env .env.other # uses .env.other
 */
import path from "node:path"

import { WebClient } from "@slack/web-api"
import dotenv from "dotenv"

// Relative to the workspace root, not the cwd: the single .env lives there, while
// `pnpm --filter @mitten/bot` runs from apps/bot. An absolute --env passes through unchanged.
const envIndex = process.argv.indexOf("--env")
const envFile = (envIndex === -1 ? undefined : process.argv[envIndex + 1]) ?? ".env"
const envPath = path.resolve(__dirname, "../../..", envFile)
dotenv.config({ path: envPath })

const reason = (err: unknown) => {
  const { data, message } = err as { data?: { error?: string }; message?: string }
  return data?.error ?? message
}

async function main(): Promise<void> {
  const token = process.env.SLACK_BOT_TOKEN
  const channel = process.env.CHANNEL

  console.log(`\nenv file              ${envPath}`)
  console.log(`SLACK_BOT_TOKEN       ${token ? `${token.slice(0, 15)}...${token.slice(-6)}` : "NOT SET"}`)
  console.log(`SLACK_SIGNING_SECRET  ${process.env.SLACK_SIGNING_SECRET ? "set" : "NOT SET"}`)
  console.log(`CHANNEL               ${channel || "NOT SET"}\n`)
  if (!token || !channel) {
    console.error("Set both SLACK_BOT_TOKEN and CHANNEL.")
    process.exit(1)
  }

  const slack = new WebClient(token)

  const auth = await slack.auth.test().catch((err: unknown) => {
    console.error(`auth.test failed: ${reason(err)}`)
    return process.exit(1)
  })
  console.log(
    `auth.test           bot ${auth.bot_id}, user ${auth.user_id}, team ${auth.team} (${auth.team_id}) ${auth.url}`
  )

  try {
    const { channel: found } = await slack.conversations.info({ channel })
    console.log(`conversations.info  #${found?.name}, member ${found?.is_member}, archived ${found?.is_archived}`)
  } catch (err) {
    console.error(`conversations.info failed: ${reason(err)}`)
    console.error("  The likely culprit: invite the bot, and check the ID belongs to this token's workspace.")
  }

  try {
    const posted = await slack.chat.postMessage({ channel, text: `test-slack.ts ping, ${new Date().toISOString()}` })
    console.log(`chat.postMessage    posted ts ${posted.ts} in ${posted.channel}\n`)
  } catch (err) {
    const code = reason(err)
    console.error(`chat.postMessage failed: ${code}`)
    if (code === "channel_not_found") {
      console.error("  The ID may not exist in this workspace, the bot may not be a member (/invite @botname),")
      console.error("  or the token and the channel ID come from different workspaces.")
    }
  }
}

void main()

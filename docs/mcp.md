# MCP server

`apps/mcp` lets an AI assistant (Claude Code, Claude Desktop, Cursor, any
[MCP](https://modelcontextprotocol.io) client) read and run mitten: "what's tracked in #backend?",
"which PRs have been quiet for two weeks?", "stop tracking the merged ones". It is a third way into
the bot's `/admin` API, beside the console, and follows the same rules: it never touches Postgres or
Redis, and the bot checks every call and writes every action to the audit log.

It runs on your computer, started by the assistant, and speaks MCP over stdin and stdout.

## What it needs

- **The bot with `/admin` on**: `CONSOLE_API_SECRET` set on the bot, as for the console. The console
  itself does not need to run.
- **An admin**: an email on the bot's `CONSOLE_ADMIN_EMAILS`, and that person's Slack member ID
  (in Slack, their profile → **⋮** → **Copy member ID**). The server acts as them: the audit log
  names them, and a Stop's 🛑 confirmation says "from the admin console", as the console's does.
- **Node.js 24** and this repository, built once:

  ```bash
  pnpm install
  ```

  ```bash
  pnpm build:packages && pnpm --filter @mitten/mcp build
  ```

## Settings

The assistant passes these to the server as environment variables.

| Variable | Value |
| --- | --- |
| `CONSOLE_API_SECRET` | The bot's value. Required |
| `MITTEN_ADMIN_EMAIL` | An email on the bot's `CONSOLE_ADMIN_EMAILS`. Required |
| `MITTEN_ADMIN_SLACK_ID` | That admin's Slack member ID, `U…`. Required |
| `MITTEN_BOT_URL` | Where the bot listens. Default `http://localhost:7060`; a deployed bot is wherever the console's `BOT_URL` points |
| `MITTEN_MCP_WRITES` | `on` adds the tools that change things. Default `off`: read only |

A wrong value fails the server at start with every problem named; a refusal from the bot names the
setting to fix.

## Add it to an assistant

**Claude Code**, from the repository root (replace the three values):

```bash
claude mcp add mitten --env CONSOLE_API_SECRET=… --env MITTEN_ADMIN_EMAIL=you@example.com --env MITTEN_ADMIN_SLACK_ID=U0123ABCD -- node "$PWD/apps/mcp/dist/index.js"
```

The command lands in your shell history with the secret in it; clear that line afterwards, or use
the JSON form.

**Claude Desktop, Cursor and others** take JSON (Claude Desktop: **Settings** → **Developer** →
**Edit Config**):

```json
{
  "mcpServers": {
    "mitten": {
      "command": "node",
      "args": ["/path/to/mitten/apps/mcp/dist/index.js"],
      "env": {
        "CONSOLE_API_SECRET": "…",
        "MITTEN_ADMIN_EMAIL": "you@example.com",
        "MITTEN_ADMIN_SLACK_ID": "U0123ABCD"
      }
    }
  }
}
```

Add `"MITTEN_MCP_WRITES": "on"` to `env` when you want the assistant to act, not only read.

## Tools

| Tool | Does | Console page |
| --- | --- | --- |
| `status` | Paused or not, failed jobs, channels and people waiting for an admin | Sidebar |
| `overview` | Health, counts, posts in the last 24 h, quiet PRs, the latest posts | Overview |
| `health` | Postgres, Redis, queues, the last webhook from each git host | Health |
| `setup` | Slack scopes granted, webhooks arriving, a first tracked PR | Setup |
| `usage` | Trackings per week, posts per day, the top repositories and channels | Usage |
| `list_trackings`, `get_tracking` | Tracked PRs with filters; one PR's threads and timeline | Pull requests |
| `list_channels` | Channels, on, off or waiting | Channels |
| `list_users`, `get_user` | People, their kind, whether they may track | Users |
| `settings` | The access defaults | Settings |
| `audit_log` | What admins did | Audit log |
| `stop_trackings` | Stop tracking PRs by id; 🛑 in each thread. Writes | Pull requests |
| `pause`, `resume` | Pause or resume mitten for everyone. Writes | Health |
| `set_channel` | Turn mitten on or off in one channel. Writes | Channels |
| `set_user_tracking` | Let one person track, or not, or follow the default. Writes | Users |
| `retry_failed` | Retry a queue's failed jobs. Writes | Health |

Changing the access defaults and unlinking accounts stay in the console.

## What the assistant sees

Every answer goes to the assistant's model provider: PR titles and links, channel names, Slack
member IDs and names, and in the audit log, admins' emails. Use it where your workspace's policy
allows that. The secret and tokens never appear in an answer.

import { REPO, SITE, raw } from "@/links"

// Built once into out/llms.txt: the static export runs this handler at build time.
export const dynamic = "force-static"

/** The site's index for AI agents, in the llms.txt format (https://llmstxt.org). */
const BODY = `# mitten

> A self-hosted Slack bot that syncs GitHub pull requests and GitLab merge requests into Slack threads: paste a PR link, and every push, review, comment, merge and close posts under it.

mitten runs in Docker next to Postgres and Redis, and needs a public HTTPS address for Slack and the git hosts to reach it. The admin console is optional: without it, mitten runs on fixed defaults. Secrets live in \`.env\`; an agent helping someone set mitten up never reads that file or asks for secrets in chat, and checks the setup with \`pnpm diagnose\` instead.

## Docs

- [Setup from scratch](${SITE}/setup.md): every step from nothing to a working bot, on one computer with Docker and ngrok, including which steps an AI agent can run
- [Using mitten](${raw("docs/pr-tracking.md")}): tracking a PR, what gets posted, commands, account linking
- [Concepts](${raw("docs/concepts.md")}): the vocabulary the code and docs use
- [Architecture](${raw("docs/architecture.md")}): the system as built, from webhook to Slack thread
- [Deployment](${raw("docs/deployment.md")}): compose, TLS, migrations, upgrades, backups, replicas

## Optional

- [Slack app setup](${raw("docs/slack-app-setup.md")}): the manifest, secrets, custom emoji, scopes
- [GitHub setup](${raw("docs/github-app-setup.md")}): the GitHub App, permissions, events, Enterprise Server
- [GitLab setup](${raw("docs/gitlab-setup.md")}): webhook, access token, OAuth application, self-managed
- [Admin console](${raw("docs/console.md")}): the optional admin UI
- [MCP server](${raw("docs/mcp.md")}): connect an AI assistant to a running mitten, to ask about it or act on it
- [Source code](${REPO}): instructions for coding agents are in AGENTS.md
`

export function GET(): Response {
  return new Response(BODY, { headers: { "Content-Type": "text/plain; charset=utf-8" } })
}

---
name: setup-local
description: Walk a person through setting up mitten on their own computer with Docker and ngrok, following docs/setup.md. Runs the terminal steps, hands the browser steps to the person, and checks with pnpm diagnose. Use when someone asks to set up, install, run or self-host mitten locally, or to finish or debug a half-done setup.
---

# Set up mitten locally

`docs/setup.md` is the guide; this skill is how to run it with the person. Read the guide first,
including its section "Optional: set it up with an AI agent": its table says which steps are
theirs and which are yours. Follow the guide's order and wording; don't invent steps.

## Rules

- **Never read, print or edit `.env` or a `*.pem` file.** Don't ask the person to paste a token,
  key or secret into the chat either: they paste it into `.env` themselves. To learn what is set
  and whether it works, run `pnpm diagnose`; it prints verdicts, never values.
- **Their steps are theirs.** For a browser step, say which step it is (for example "step 4.3")
  and what to bring back ("tell me when the App is created"), then wait. Don't click through
  Slack, GitHub or GitLab for them.
- Ask once, up front: GitHub, GitLab or both; with or without the admin console; their ngrok
  domain (`YOUR_HOST`, not a secret). Skip the guide's sections they don't need.

## Your steps

1. **Check the tools** ("What you need"): `docker info`, `git --version`, `ngrok version`,
   `openssl version`. Name anything missing and link the guide's download.
2. **Step 1**: clone if not already in the repository; `cp .env.example .env` only if `.env` does
   not exist (`test -f .env`). Never overwrite an existing one.
3. **Step 2.3**: once they have run ngrok's authtoken command and claimed a domain, start the
   tunnel in the background and keep it running: `ngrok http 7060 --url https://YOUR_HOST`.
4. **Steps 3.1 and 3.2**: in `slack-app-manifest.yml`, replace each `YOUR_HOST` with their domain
   and delete the two `redirect_urls` lines (the console step adds one back). Then hand over steps
   3.3 to 3.8.
5. **Before step 8**: run `pnpm diagnose --offline` (needs `pnpm install` once). Fix nothing
   yourself in `.env`: read the failures to them, with the guide step that sets each value.
6. **Step 8**: uncomment the `build:` lines under `x-mitten` in `docker-compose.yml`, then
   `docker compose up -d --build` (run in the background; the first build takes minutes),
   `docker compose ps -a`, and `docker compose logs app` until `HTTP server listening`. Then
   `pnpm diagnose`.
7. **Steps 9 and 10** are theirs. After each thing they fix, run `pnpm diagnose` again.
8. **Admin console**, if they want it: the guide's tunnel config (1), uncommenting the console's
   `build:` (4) and `docker compose --profile console up -d --build` (5) are yours; the redirect URL
   (2) and the console's `.env` lines (3) are theirs.

## When something fails

- `pnpm diagnose` names the failing check and its fix; quote that line, and the guide step it
  points to.
- The bot does not start: `docker compose logs app` names a missing or bad variable by name, never
  its value. `docker compose logs migration` if the migration exited non-zero.
- A webhook delivery shows 401 or 404: step 9 explains both.
- Done means: `pnpm diagnose` all pass, and "✅ Now tracking:" in their Slack thread (step 10).

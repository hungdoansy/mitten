<!-- The AI copy of the site's /setup page (apps/site/src/app/setup/page.tsx): same steps, same words. Change both together; see .claude/rules/docs.md. -->

# Setting up mitten from scratch

This guide takes you from nothing to mitten posting in a Slack thread, step by step, on your own
computer. mitten runs in Docker, and [ngrok](https://ngrok.com) gives it the public HTTPS address
that Slack, GitHub and GitLab need to reach it. Plan on about an hour the first time, most of it
clicking through Slack and GitHub or GitLab.

Each step says where every value comes from and which line of `.env` it goes in, so by the end
`.env` is complete. Follow the steps in order: later steps use what earlier ones produce.

**You do not need the admin console.** mitten runs on its own with sensible defaults; see
[Running without the admin console](#running-without-the-admin-console). The console is an
optional web UI you can add at any time, in the last step.

## What you need

- **Docker Desktop** ([download](https://www.docker.com/products/docker-desktop/)), running.
- **git**, to download mitten.
- **An ngrok account**, free ([sign up](https://dashboard.ngrok.com/signup)), and the ngrok
  program ([download](https://ngrok.com/download)).
- **Slack**: permission to create and install apps in your workspace. A test workspace is best for
  a first try.
- **GitHub**: owner of the organization (or your own account) whose repositories mitten should
  follow. **Or GitLab**: Owner or Maintainer of the group, or of each project on the Free tier. Or
  both.
- A terminal. `openssl`, which macOS and Linux already have, generates the secrets you make up:

  ```bash
  openssl rand -hex 32
  ```

  Every "new secret" below means running this and copying what it prints.

Keep your computer awake while mitten runs: when it sleeps, the tunnel closes and Slack, GitHub and
GitLab cannot reach mitten.

## Optional: set it up with an AI agent

An AI coding agent (Claude Code, Codex, Cursor) opened in the `mitten` folder can run the terminal
parts of this guide while you do the browser parts. Ask it: *Follow docs/setup.md with me.* Who
does what:

| Step | You, in a browser or editor | The agent, in the terminal |
| --- | --- | --- |
| What you need | Install Docker Desktop and ngrok; have the accounts | Check that Docker, git, ngrok and openssl are installed |
| 1 | Open `.env` in an editor | Clone mitten; `cp .env.example .env` |
| 2 | Run ngrok's authtoken command (2.1); claim the domain (2.2); set `BASE_URL` (2.4) | Start the tunnel and keep it running (2.3) |
| 3 | Create and install the app; copy its token and secret (3.3 to 3.8) | Put `YOUR_HOST` in the manifest; remove `redirect_urls` (3.1, 3.2) |
| 4, 5, 6 | Everything: the forms, the secrets, the tokens | Nothing |
| 7 | Check the lines it lists | Nothing |
| 8 | Nothing | Everything, ending with `pnpm diagnose` (8.6) |
| 9, 10 | Everything: Retry, Redeliver, Test, then try it in Slack | `pnpm diagnose` after each fix |
| Admin console | The redirect URL (2); the console's `.env` lines (3) | The second tunnel (1); building (4); starting it (5) |

**Secrets stay out of the chat.** Paste tokens and keys into `.env` yourself, never into the
conversation: what you type to an agent goes to its provider. The agent does not read `.env`
either; mitten's agent instructions forbid it. `pnpm diagnose` tells it which values are set and
whether they work, without printing them.

## 1. Download mitten and start `.env`

1. Download the code and go into it:

   ```bash
   git clone https://github.com/hungdoansy/mitten.git
   ```

   ```bash
   cd mitten
   ```

2. Make your own `.env` from the example. Every later step fills in part of it:

   ```bash
   cp .env.example .env
   ```

   Open `.env` in an editor and keep it open. Lines starting with `#` are comments; to
   "uncomment" a line, delete its leading `# `.

## 2. Get a public address with ngrok

Slack, GitHub and GitLab only call HTTPS addresses on the internet. ngrok forwards one to your
computer.

1. **Connect ngrok to your account.** In the ngrok dashboard, **Getting Started** → **Your
   Authtoken**, copy the command shown and run it. It looks like:

   ```bash
   ngrok config add-authtoken 2abc…
   ```

2. **Claim your free static domain.** In the dashboard, **Domains** (or **Universal Gateway** →
   **Domains**) → **New Domain** (the free plan gives one). You get a name like
   `calm-otter-quickly.ngrok-free.app`. This guide calls it `YOUR_HOST`. It never changes, so what
   you register with Slack and GitHub keeps working after a restart.
3. **Start the tunnel** in its own terminal window, and leave it running for as long as you use
   mitten:

   ```bash
   ngrok http 7060 --url https://calm-otter-quickly.ngrok-free.app
   ```

   It shows **Session Status: online** and forwards your domain to port 7060, where mitten will
   listen. Until mitten starts, visiting the address shows an ngrok error; that is expected.

4. **In `.env`**, set mitten's public address, with `https://` and no trailing slash:

   ```bash
   BASE_URL=https://calm-otter-quickly.ngrok-free.app
   ```

## 3. Create the Slack app

1. **Edit the manifest.** Open `slack-app-manifest.yml` and replace each `YOUR_HOST` with your
   ngrok domain, without `https://`, for example `calm-otter-quickly.ngrok-free.app`. It appears
   in three URLs: the slash command, event subscriptions and interactivity.
2. **Remove the console's sign-in URL.** Delete these two lines; the console step adds it back if
   you want it:

   ```yaml
     redirect_urls:
       - https://YOUR_CONSOLE_HOST/api/auth/slack/callback
   ```

3. **Create the app.** Open <https://api.slack.com/apps> → **Create New App** → **From a
   manifest** → pick your workspace → **Next** → the **YAML** tab → replace what is there with the
   whole edited manifest → **Next** → **Create**.
4. **Install it.** In the left menu, **Install App** → **Install to Workspace** → **Allow**.
5. **`SLACK_BOT_TOKEN`**: still on **Install App**, copy the **Bot User OAuth Token**, which starts
   with `xoxb-`. In `.env`:

   ```bash
   SLACK_BOT_TOKEN=xoxb-…
   ```

6. **`SLACK_SIGNING_SECRET`**: in the left menu, **Basic Information** → **App Credentials** →
   **Signing Secret** → **Show**, and copy it. In `.env`:

   ```bash
   SLACK_SIGNING_SECRET=…
   ```

   Ignore the Client ID and Client Secret on the same page; only the console uses them.

7. **Optional: the icon.** Still on **Basic Information**, under **Display Information**, upload
   `assets/logo/app-icon.png` as the **App icon**, set **Background color** to `#d4372d`, and
   **Save Changes**.
8. **Optional: the two custom emoji.** In Slack itself, click your workspace name → **Tools &
   settings** → **Customize workspace** → **Emoji** → **Add Custom Emoji**. Upload
   `assets/emoji/mitten.png` with the name `mitten`, then `assets/emoji/pr-merged.png` with the
   name `pr-merged`. The first lets people track a PR by reacting `:mitten:`; the second is the
   badge mitten adds to a message when its PR merges.

Under **Event Subscriptions**, Slack says the request URL is not verified. That is expected until
mitten is running; step 9 fixes it.

## 4. GitHub (skip if you only use GitLab)

mitten reads GitHub through a GitHub App you create.

1. **Open the form.** For an organization: its **Settings** → **Developer settings** → **GitHub
   Apps** → **New GitHub App**. For your own account: your profile picture → **Settings** →
   **Developer settings** → **GitHub Apps** → **New GitHub App**.
2. **`GITHUB_WEBHOOK_SECRET`**: make a new secret now. Put it in `.env`, uncommenting the line:

   ```bash
   GITHUB_WEBHOOK_SECRET=…
   ```

3. **Fill in the form:**

   | Field | Value |
   | --- | --- |
   | GitHub App name | anything unique, e.g. `mitten-yourname` |
   | Homepage URL | `https://YOUR_HOST` |
   | Callback URL | leave empty (step 6 sets it, if you want linking) |
   | Webhook → Active | checked |
   | Webhook URL | `https://YOUR_HOST/webhooks/github` |
   | Webhook secret | the same secret as `GITHUB_WEBHOOK_SECRET` |
   | Repository permissions → Pull requests | Read-only |
   | Repository permissions → Issues | Read-only |
   | Repository permissions → Metadata | Read-only (set for you) |
   | Subscribe to events | **Pull request**, **Pull request review**, **Pull request review comment**, **Issue comment** |
   | Where can this GitHub App be installed? | Only on this account |

   Leave every other permission at **No access**: mitten never writes to GitHub.

4. Press **Create GitHub App**.
5. **`GITHUB_APP_ID`**: the **App ID** is the number at the top of the page that opens. In `.env`:

   ```bash
   GITHUB_APP_ID=123456
   ```

6. **`GITHUB_PRIVATE_KEY`**: scroll to the bottom, **Private keys** → **Generate a private key**.
   A `.pem` file downloads. `.env` needs it on one line, with `\n` where each line break was. This
   prints it that way (use your file's name):

   ```bash
   awk 'NF { printf "%s\\n", $0 }' ~/Downloads/mitten-yourname.2026-11-03.private-key.pem
   ```

   Copy the output and paste it between double quotes in `.env`:

   ```bash
   GITHUB_PRIVATE_KEY="-----BEGIN RSA PRIVATE KEY-----\nMIIE…\n-----END RSA PRIVATE KEY-----\n"
   ```

7. **Install the App.** In the App's left menu, **Install App** → **Install** next to your
   organization or account → **All repositories**, or **Only select repositories** and pick them →
   **Install**. mitten can only follow PRs in the repositories chosen here.

`GITHUB_APP_ID`, `GITHUB_PRIVATE_KEY` and `GITHUB_WEBHOOK_SECRET` together turn GitHub on in
mitten. Leave `GITHUB_BASE_URL` commented out unless you use GitHub Enterprise Server; then set it
to your server's address, e.g. `https://github.acme.io`, and create the App there.

## 5. GitLab (skip if you only use GitHub)

mitten reads GitLab through a webhook, which brings events in, and an access token, which reads
merge requests.

1. **`GITLAB_WEBHOOK_SECRET`**: make a new secret. In `.env`, uncommenting the line:

   ```bash
   GITLAB_WEBHOOK_SECRET=…
   ```

2. **Add the webhook.** In the group: **Settings** → **Webhooks** → **Add new webhook**:

   | Field | Value |
   | --- | --- |
   | URL | `https://YOUR_HOST/webhooks/gitlab` |
   | Secret token | the same secret as `GITLAB_WEBHOOK_SECRET` |
   | Trigger | **Merge request events** and **Comments** |
   | Enable SSL verification | checked |

   Then **Add webhook**. Group webhooks need GitLab Premium or Ultimate. On the Free tier, add the
   same webhook to each project instead, under the project's **Settings** → **Webhooks**.

3. **`GITLAB_TOKEN`**: create the access token.
   - Premium, Ultimate or self-managed: in the group, **Settings** → **Access tokens** → **Add new
     token**. Any name, an expiry date, role **Reporter**, scope **`read_api`** → **Create group
     access token**.
   - gitlab.com Free: create a separate GitLab user for mitten, add it as **Reporter** to each
     project, then as that user, **Edit profile** → **Access** → **Personal access tokens** →
     **Generate token** → **Legacy token**, with scope **`read_api`**.

   Copy the token (it starts `glpat-`; GitLab shows it once). In `.env`:

   ```bash
   GITLAB_TOKEN=glpat-…
   ```

   When it expires, MR titles stop showing and events post unchecked until you replace it.

`GITLAB_TOKEN` and `GITLAB_WEBHOOK_SECRET` together turn GitLab on. Leave `GITLAB_BASE_URL`
commented out unless you use self-managed GitLab; then set it to its address, e.g.
`https://gitlab.acme.io`.

## 6. Optional: account linking

Linking lets each person connect their GitHub or GitLab account to Slack, so their comments and
reviews post under their own Slack name and avatar.
mitten works without it, and you can add it later. Skip to step 7 to leave it off.

1. **`ENCRYPTION_KEY`**: make a new secret. It encrypts the tokens linking stores. In `.env`:

   ```bash
   ENCRYPTION_KEY=…
   ```

   Keep a copy somewhere safe. If it is lost or changed, everyone has to link again.

2. **GitHub, `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`**: on the GitHub App's page
   (**General**):
   1. Set **Callback URL** to `https://YOUR_HOST/auth/github/callback` and **Save changes** at
      the bottom. Leave "Request user authorization (OAuth) during installation" unchecked.
   2. Copy the **Client ID**, which starts with `Iv` (not the App ID).
   3. Under **Client secrets**, **Generate a new client secret** and copy it right away; GitHub
      shows it once.

   In `.env`:

   ```bash
   GITHUB_CLIENT_ID=Iv…
   GITHUB_CLIENT_SECRET=…
   ```

3. **GitLab, `GITLAB_CLIENT_ID` and `GITLAB_CLIENT_SECRET`**: in the group, **Settings** →
   **Applications** (or, with no group, your user settings → **Access** → **Applications**) →
   **Add new application**. Any name, **Redirect URI**
   `https://YOUR_HOST/auth/gitlab/callback`, **Confidential** checked, scope **`read_user`** only
   → **Save application**. Copy the **Application ID** and the **Secret**. In `.env`:

   ```bash
   GITLAB_CLIENT_ID=…
   GITLAB_CLIENT_SECRET=…
   ```

When someone links, their browser opens your ngrok address. ngrok's free plan first shows a
warning page there; they press **Visit Site** to go on.

## 7. Check the rest of `.env`

Everything else can stay as `.env.example` has it. What each remaining line is:

| Line | Leave it as | What it is |
| --- | --- | --- |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | `mitten` | The database Docker creates. It is only reachable inside Docker. To use another password, change it before the first start: the database keeps the one it was created with |
| `DATABASE_URL` | as is | Used by tools run outside Docker; Docker sets its own |
| `REDIS_URL` | as is | Same: Docker sets its own |
| `PORT` | `7060` | The port mitten listens on, which ngrok forwards to |
| `NODE_ENV` | `development` | Docker sets `production` inside the container |
| `APP_ENV` | `development` | A label shown in the logs |
| `LOG_LEVEL` | `info` | `debug` logs much more |
| The console block | commented out | Only for the console; see the last step |

Check you filled in: `SLACK_BOT_TOKEN`, `SLACK_SIGNING_SECRET`, `BASE_URL`, and the GitHub lines,
the GitLab lines, or both. If something is missing or half filled in, mitten refuses to start and
names it, so you will know.

## 8. Start mitten

mitten's image is not published yet, so Docker builds it from your download.

1. **Turn on building.** Open `docker-compose.yml`. Near the top, under `x-mitten`, uncomment the
   three `build:` lines so they read:

   ```yaml
     build:
       context: .
       dockerfile: apps/bot/Dockerfile
   ```

2. **Build and start** the database, Redis, the one-off database setup and the bot. The first
   build takes a few minutes:

   ```bash
   docker compose up -d --build
   ```

3. **Check what runs.** `migration` sets up the database and stops with `Exited (0)`; `app`,
   `postgres` and `redis` keep running:

   ```bash
   docker compose ps -a
   ```

4. **Read mitten's log.** It ends with `HTTP server listening` and no error. Press Ctrl+C to stop
   reading; mitten keeps running.

   ```bash
   docker compose logs -f app
   ```

   If a variable is missing or wrong, the log names it. Fix `.env` and run
   `docker compose up -d` again. If `migration` failed, `docker compose logs migration` says why.

5. **Check it answers**, first directly, then through ngrok:

   ```bash
   curl -fsS localhost:7060/health
   ```

   ```bash
   curl -fsS https://calm-otter-quickly.ngrok-free.app/health
   ```

   Both print Postgres and Redis as up. If only the second fails, check that the ngrok window still
   says **online**.

6. **Optional: check everything at once.** With [Node.js 24](https://nodejs.org) and
   [pnpm](https://pnpm.io/installation) installed:

   ```bash
   pnpm install
   ```

   ```bash
   pnpm diagnose
   ```

   It checks every `.env` value, the Slack token, the GitHub App or GitLab token, and that mitten
   answers both directly and through ngrok: one line per check, naming what to fix. It never prints
   a secret.

## 9. Connect Slack, GitHub and GitLab to mitten

1. **Slack**: in the app's settings, **Event Subscriptions** → next to **Request URL**, **Retry**.
   It turns to **Verified**.
2. **GitHub**: on the App's page, **Advanced** → **Recent Deliveries**. GitHub sent a `ping` when
   you created the App, which failed because mitten was not running yet. Open it → **Redeliver** →
   **Yes, redeliver this payload**. The new delivery shows **200**.
   - **401**: the App's webhook secret and `GITHUB_WEBHOOK_SECRET` differ.
   - **404**: GitHub is not on in mitten: one of `GITHUB_APP_ID`, `GITHUB_PRIVATE_KEY`,
     `GITHUB_WEBHOOK_SECRET` is still commented out.
3. **GitLab**: **Settings** → **Webhooks** → **Test** next to your webhook → **Merge request
   events**. GitLab shows **Hook executed successfully: HTTP 200**. 401 and 404 mean the same as
   for GitHub.

After changing `.env`, run `docker compose up -d` so mitten picks it up.

## 10. Try it

1. In a Slack channel, invite mitten:

   ```
   /invite @mitten
   ```

2. Ask what it sees:

   ```
   /mitten status
   ```

   It answers, only to you, that it is in the channel and which of GitHub and GitLab are on.

3. Post a top-level message with the word **review** and a link to an open PR in a repository the
   App was installed on:

   ```
   review https://github.com/acme/api/pull/42
   ```

   mitten replies in the thread with **✅ Now tracking:** and the PR's title.

4. On that PR, leave a comment. Within a few seconds it appears in the thread.

mitten is running. [Using mitten](pr-tracking.md) is the guide to share with your team.

If nothing happens:

- `/mitten` fails with `dispatch_failed`: Slack cannot reach mitten. Check the ngrok window and
  step 8.5.
- No reply in a private channel only: the app is missing the `message.groups` event; recreate it
  from the manifest.
- The confirmation says mitten **can't read** the PR: the GitHub App is not installed on that
  repository (step 4.7), or the GitLab token cannot see that project.
- Anything else: `pnpm diagnose` (step 8.6) names what is wrong.
- More: [Slack troubleshooting](slack-app-setup.md#troubleshooting).

## Stopping and starting again

- Stop mitten: `docker compose stop`. Your trackings stay in the database.
- Start it again: start ngrok (step 2.3), then `docker compose up -d`. Nothing needs registering
  again, because the ngrok domain stays the same.
- Remove everything, data included: `docker compose down -v`.

## Running without the admin console

Everything above works with no console. Without it, mitten uses these defaults:

| | Without the console |
| --- | --- |
| A channel mitten is invited to | on |
| A channel shared with another organization (Slack Connect) | off |
| Full members of the workspace | can track |
| Guests (single- and multi-channel) | cannot track |
| People from other organizations | cannot track |

Someone who cannot track, or who tries in a channel mitten is off in, gets one private note saying
so. Anyone can stop tracking a PR they started.

What only the console can do:

- change those defaults, or turn mitten on or off in one channel or for one person;
- pause mitten for everyone (without it, `docker compose stop app`);
- show failed jobs and retry them (without it, `docker compose logs app`);
- stop trackings in bulk, and show usage and the audit log;
- send admins a Slack DM when a channel or a person waits for approval.

If those defaults suit you, you never need the console.

## Optional: add the admin console

The console is a second container, at a second ngrok address. Details: [console.md](console.md).

1. **A second tunnel.** One ngrok tunnel forwards one port, and the console listens on 7061. Stop
   the ngrok window from step 2 (Ctrl+C), save this as `ngrok-mitten.yml` with your domain, and
   start both tunnels from it:

   ```yaml
   version: 3
   endpoints:
     - name: mitten
       url: https://calm-otter-quickly.ngrok-free.app
       upstream:
         url: 7060
     - name: console
       upstream:
         url: 7061
   ```

   ```bash
   ngrok start mitten console --config "$(ngrok config check | sed 's/.* at //')" --config ngrok-mitten.yml
   ```

   The console gets a random address such as `https://1a2b-3c4d.ngrok-free.app`, shown in the
   ngrok window. The free plan has one static domain, so this address changes each time ngrok
   restarts, and the next step must be repeated with the new one.

2. **Slack**: in the app's settings, **OAuth & Permissions** → **Redirect URLs** → **Add New
   Redirect URL** → `https://CONSOLE_ADDRESS/api/auth/slack/callback` → **Add** → **Save URLs**.
   Add no user scopes.
3. **`.env`**: uncomment the console block and fill it in:

   | Line | Where it comes from |
   | --- | --- |
   | `CONSOLE_API_SECRET` | a new secret |
   | `CONSOLE_SESSION_SECRET` | another new secret |
   | `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET` | the Slack app's **Basic Information** → **App Credentials** |
   | `SLACK_TEAM_ID` | your workspace id: open Slack in a browser, it is the `T…` in `app.slack.com/client/T…/…` |
   | `CONSOLE_ADMIN_EMAILS` | the Slack email addresses allowed in, comma-separated |
   | `CONSOLE_URL` | the console's ngrok address, so mitten's approval DMs link to it |
   | `BOT_URL` | leave commented out: Docker sets it |

4. **Turn on building** for the console too: in `docker-compose.yml`, under `console:`, uncomment
   its three `build:` lines.
5. **Start it.** This also restarts mitten with the new lines:

   ```bash
   docker compose --profile console up -d --build
   ```

6. Open the console's ngrok address and **Sign in with Slack**.

To remove it again: `docker compose stop console`, then comment out `CONSOLE_API_SECRET` and run
`docker compose up -d`. Settings you changed in the console stay in effect.

## Next

- [Who sees what](deployment.md#who-sees-what): a tracked private PR is visible to the whole
  channel.
- [Deployment](deployment.md): running mitten on a server, with upgrades and backups.
- To work on mitten's code rather than run it: [CONTRIBUTING.md](../CONTRIBUTING.md).

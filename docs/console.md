# Admin console

`apps/console` is an optional web UI for whoever runs mitten: a sidebar of pages, in light or dark
(or following the system). Every page asks the bot's `/admin` API for what it shows, and every
action goes through it too; the console has no database, Redis or bot token of its own.

| Page | Shows | Can do |
| --- | --- | --- |
| **Overview** | Health at a glance, trackings, posts in the last day, failed jobs, linked accounts, recent posts, and what needs a look | |
| **Health** | Postgres, Redis, Slack and bot checks; when each host's webhook last arrived or was rejected; every queue's counts; the newest failed jobs with Bull's reason | Pause or resume mitten; retry a failed job, or every failed job in a queue |
| **Pull requests** | Every tracking. Search by repository, PR link, `owner/repo#12`, PR number, channel, or who tracked it (Slack name or id); filter by provider, channel, status, *quiet* (nothing posted for 14 days) and *merged or closed* (from the last host check) | Stop one or all filtered trackings; check every tracked PR against GitHub and GitLab |
| **Pull request** (one tracking) | Where it posts, who tracked it, and a timeline of every post, with errors | Stop tracking |
| **Channels** | Every channel mitten is or was in, waiting ones first: on, off or waiting for an admin, private or shared, tracked PRs, last activity | Turn mitten on or off in a channel |
| **Users** | Everyone who used mitten or tried to, refused people first: member, guest or other organization, whether they can track and why, linked accounts, PRs tracking; filter by kind, on or off, refused | |
| **User** (one person) | Their switch and where it comes from, linked accounts, the PRs they started, 90 days of activity | Turn tracking on or off for them, or reset to the default |
| **Linked accounts** | Who linked which GitHub or GitLab account (each linking to its profile); search by git username or Slack name, filter by provider | Unlink, revoking the token at the host |
| **Usage** | New trackings per week, posts per day, busiest repositories and channels, what gets posted | |
| **Audit log** | Every action taken here: who, on what, and the bot's answer; filter by action, admin and outcome | |
| **Settings** | The access defaults: new channels, shared channels, who can track by kind, approval DMs | Change them, after a review of what each change does |
| **Setup** | A checklist of what works, and the webhook, callback and Slack URLs to paste into each host | |

Every list shows which rows it holds (`1–10 of 120`), a button per page (`1 … 4 5 6 … 12`), and
10 rows per page by default; the pager switches to 25, 50 or 100. A search by Slack name
asks Slack about each distinct person in the list, up to 200, since only Slack ids are stored.

The light theme declares `color-scheme: only light` and the page carries `darkreader-lock`, so a
browser's forced dark mode or the Dark Reader extension does not repaint it.

Opening the console without a session shows a sign-in page with a **Sign in with Slack** button,
not a jump straight to Slack. Signing out, an expired session and a refused sign-in (not an admin,
another workspace) land there too, with a line saying which.

Admins sign in with Slack. Only people in your workspace whose verified Slack email is on
`CONSOLE_ADMIN_EMAILS` get in.

## Set it up

1. In `slack-app-manifest.yml`, keep the `redirect_urls` entry and replace `YOUR_CONSOLE_HOST`
   with the console's host. For an app you already created, add the URL under **OAuth &
   Permissions → Redirect URLs**. Sign-in asks for `openid email` itself, so add no user scopes:
   under **User Token Scopes** they make reinstalling fail with "Invalid permissions requested".
2. Fill in the console block of `.env`:

   | Variable | Value |
   | --- | --- |
   | `CONSOLE_API_SECRET` | `openssl rand -hex 32` (at least 32 characters); the **same value on the bot**. Signs the console's per-request tokens to the bot |
   | `BOT_URL` | where the console reaches the bot; `docker-compose.yml` sets `http://app:7060`. Plain `http://` only to loopback, a compose service name or a private address; anywhere else it must be `https://` |
   | `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET` | **Basic Information → App Credentials** of the Slack app |
   | `CONSOLE_SESSION_SECRET` | `openssl rand -hex 32` (at least 32 characters); signs the session cookie. Never reuse `ENCRYPTION_KEY` |
   | `SLACK_TEAM_ID` | the workspace id, `T…` (in the workspace's URL at `app.slack.com/client/T…`) |
   | `CONSOLE_ADMIN_EMAILS` | comma-separated admin emails |
   | `CONSOLE_URL` | optional, **on the bot**: the console's public URL, so the approval DMs mitten sends admins link to the page that acts on them |

   The bot reads `CONSOLE_API_SECRET` and `CONSOLE_ADMIN_EMAILS` too, and `CONSOLE_URL` alone, and
   restarts to pick them up.
   Without the secret its `/admin` API answers 404 to everything, so a bot run without a console
   exposes nothing new. With `SLACK_TEAM_ID` or `CONSOLE_ADMIN_EMAILS` unset, nobody can sign in.

   `docker-compose.yml` passes the console only these variables, not the whole `.env`: the bot's
   token, the GitHub App key and `ENCRYPTION_KEY` stay with the bot. A new console variable needs a
   line in the console service's `environment` too.
3. Start it:

   ```bash
   docker compose --profile console up -d
   ```

   It listens on port 7061. Put it behind the same TLS proxy as the bot, on its own host
   ([deployment.md](deployment.md#tls)). The session cookie is always marked `Secure` outside
   `pnpm dev:console`, so a deployed console must be served over HTTPS.

## Run it locally

```bash
pnpm dev
```

```bash
pnpm dev:console
```

Then open <http://localhost:7061>. The console reads the same root `.env` as the bot
(`next.config.ts` loads `../../.env`) and reads it only at start, so restart `pnpm dev:console`
after editing it, and restart the bot too when `CONSOLE_API_SECRET`, `CONSOLE_ADMIN_EMAILS` or
`CONSOLE_URL` changed. Locally `BOT_URL` is `http://localhost:7060`.

Sign-in redirects back to whatever host the console was opened on, at
`/api/auth/slack/callback`, and that URL must be in the Slack app's redirect URLs. Try
`http://localhost:7061/api/auth/slack/callback` first. If Slack refuses a plain `http://`
redirect, put an HTTPS tunnel in front of port 7061, add its callback URL instead, and open the
console at the tunnel's URL.

`next.config.ts` lets ngrok hosts (`*.ngrok-free.app`, `*.ngrok-free.dev`, `*.ngrok.app`,
`*.ngrok.io`) load the dev server's scripts. Next refuses them to any other origin, and a page
opened through another tunnel renders but never hydrates: buttons such as the theme switch do
nothing. Add that tunnel's host to `allowedDevOrigins`.

That tunnel is a second one: the bot's tunnel forwards to port 7060, and one tunnel forwards to
one port. ngrok's free plan gives one static domain, which the bot's tunnel should keep, so the
console's gets a random URL that changes whenever ngrok restarts; re-add the callback URL each
time. Run both from one config file, because a later `--config` file's `endpoints` list replaces
the earlier file's rather than adding to it:

```yaml
version: 3
endpoints:
  - name: mitten
    url: https://YOUR-STATIC-DOMAIN.ngrok-free.app
    upstream:
      url: 7060
  - name: console
    upstream:
      url: 7061
```

```bash
ngrok start mitten console --config "$HOME/Library/Application Support/ngrok/ngrok.yml" --config ngrok-console.yml
```

The first `--config` keeps your authtoken; the second file holds both endpoints.

## How the console reaches the bot

The console's server calls the bot's `/admin` API (`apps/console/src/lib/bot-api.ts`); the
browser never talks to the bot. Each call carries a JWT the console signs with
`CONSOLE_API_SECRET` for that one call: it names the signed-in admin and lasts 60 seconds. The bot
checks the signature, the age, and that the email is on its own `CONSOLE_ADMIN_EMAILS`, then
answers. Request and response shapes live in `packages/wire`, which both apps import.

Actions run in the bot through the same functions Slack uses: **Stop tracking** is the same
`untrack()` the Untrack shortcut and `/mitten untrack` call, and posts the same confirmation in the
thread, marked "from the admin console". The bot writes the audit entry with the admin from the
token. A host check waits up to 60 seconds, anything else 15.

When the bot does not answer, every page says so and why, instead of showing stale data, and the
sidebar marks Health **Down**. A refused token or admin names the setting to fix.

## Pausing mitten

**Health → Pause mitten** stops everything at once, on every running copy of the bot, within about
five seconds:

- verified GitHub and GitLab webhooks are acknowledged and dropped (forged ones are still refused);
- queued posts, reactions and webhooks are dropped;
- `/mitten` and the message shortcuts answer that mitten is paused; pasted links, mentions and
  reactions are ignored;
- the App Home tab shows a banner;
- a channel mitten joins, or one that becomes shared, is still recorded, so it starts off when it
  should; the inviter's note and the admins' DMs about it are not sent.

Nothing that arrives while paused is replayed on **Resume**: the next event after it posts as usual.
The switch is one row in Postgres (`bot_pause`), so a restart or a Redis eviction never resumes it on
its own. Both buttons go in the audit log.

## Channels, users and settings

Who may use mitten where is decided here; [who sees what](deployment.md#who-sees-what) has the
defaults and why.

- **Settings** save together. Editing marks a setting as changed; **Save changes** opens a review
  of each change with what it will do (how many people a default reaches, whether channels mitten
  is in change), and nothing saves until it is confirmed. A save is refused, not written over,
  when another admin saved first. Each changed setting writes an audit entry.
- **A channel default applies when mitten joins a channel**; it never changes a channel mitten is
  already in. **A default for a kind of person applies at once** to everyone with no switch of
  their own.
- **Channels** and **Users** in the sidebar show a count of what waits for an admin: channels that
  started off, and refused people with no switch yet.
- People are recorded the first time they track, untrack, are refused, run a command or link an
  account; opening App Home records nobody. Their activity is kept 90 days.
- With `CONSOLE_URL` set on the bot, the approval DMs mitten sends admins link to these pages.

## Access, and taking it away

The allowlist is read on every request, so removing an email from `CONSOLE_ADMIN_EMAILS` and
restarting the console and the bot ends that person's access at their next page load. A session lasts at most
12 hours. **Sign out** sits under the theme switch at the bottom of the sidebar.

# GitHub setup

mitten reads GitHub through a **GitHub App**: webhooks bring the events in, and the App's
installation token reads PR titles and state. The same App also does optional account linking.
GitHub Enterprise Server works the same way; see [GitHub Enterprise Server](#github-enterprise-server).

## 1. Create the App

In the organization that owns the repositories, go to **Settings → Developer settings → GitHub Apps
→ New GitHub App**.

| Field | Value |
| --- | --- |
| Homepage URL | anything, e.g. your mitten host |
| Webhook → Active | on |
| Webhook URL | `https://YOUR_HOST/webhooks/github` |
| Webhook secret | a long random string, e.g. `openssl rand -hex 32` → `GITHUB_WEBHOOK_SECRET` |
| Where can this GitHub App be installed? | Only on this account |

### Repository permissions

| Permission | Access | Why |
| --- | --- | --- |
| Pull requests | Read-only | PR events, and reading a PR's title and state |
| Issues | Read-only | Comments on a PR's conversation tab arrive as `issue_comment` events |
| Metadata | Read-only | Required by GitHub for every App |

Nothing else. mitten never writes to GitHub.

### Subscribe to events

| Event | mitten posts |
| --- | --- |
| Pull request | pushed (new commits), merged, closed, reopened |
| Pull request review | approved, changes requested, and reviews with a comment |
| Pull request review comment | inline code comments |
| Issue comment | comments on the PR (comments on plain issues are ignored) |

Other events reach mitten and are dropped. Comments, reviews and pushes from bot accounts (any
`*[bot]` login, plus `dependabot`, `renovate`, `github-actions`, `snyk-bot` and `claude`) are
ignored; a bot's merge, close or reopen still posts, so automerge and merge queues show up.

## 2. Collect the credentials

After **Create GitHub App**:

1. **App ID**, at the top of the App's page → `GITHUB_APP_ID`.
2. **Private keys → Generate a private key.** A `.pem` file downloads. Put its contents in
   `GITHUB_PRIVATE_KEY`, either on one line with `\n` for each newline (as in `.env.example`) or as a
   quoted multi-line value.

These three variables turn GitHub on. Set all of them or none; a partial set stops boot and names
what is missing.

## 3. Install the App

On the App's page, **Install App** → choose the organization → pick all repositories or a selection.
mitten only receives events from, and can only read, the repositories you pick here.

## 4. Optional: account linking

Linking ties a GitHub account to a Slack user. A linked person's comments, reviews, merges and closes
post under their own Slack name and avatar, and they are cc'd on reviews and comments on their PRs.
Each person links themselves from mitten's **Home** tab in Slack, or with `/mitten link github`.

1. On the App's page, under **Identifying and authorizing users**, set **Callback URL** to
   `BASE_URL/auth/github/callback`, e.g. `https://mitten.example.com/auth/github/callback`.
   Leave "Request user authorization (OAuth) during installation" off.
2. On the same page, copy the **Client ID** into `GITHUB_CLIENT_ID`, and under **Client secrets**,
   **Generate a new client secret** into `GITHUB_CLIENT_SECRET`.
3. Set `ENCRYPTION_KEY` to a long random string (`openssl rand -hex 32`). Linked accounts' tokens
   are stored encrypted with it; changing it later makes every stored token unreadable, and people
   must link again.

`BASE_URL` must be mitten's public URL with no trailing slash. Restart mitten after setting these.

## Setup notes

- **Where each value is.** Everything is on the App's settings page (**Settings → Developer
  settings → GitHub Apps → your App → General**):

  | Value | On the page | Variable |
  | --- | --- | --- |
  | App ID | a number at the top | `GITHUB_APP_ID` |
  | Client ID | under the App ID, starts with `Iv` | `GITHUB_CLIENT_ID` |
  | Client secrets | **Generate a new client secret** | `GITHUB_CLIENT_SECRET` |
  | Private keys | **Generate a private key**, at the bottom | `GITHUB_PRIVATE_KEY` |
  | Webhook secret | you choose it; GitHub never shows it again | `GITHUB_WEBHOOK_SECRET` |

- **App ID and Client ID are different values.** The App ID is a number and identifies the App to
  the API; the Client ID starts with `Iv` and is only for linking.
- **A client secret is shown once.** Copy it when you generate it. If it is lost, generate another
  and delete the old one.
- **The webhook path is `/webhooks/github`.** Any other path answers 404.
- **Callback URL and `BASE_URL` must agree.** GitHub refuses to send people back to a URL that is
  not registered as the App's callback, so a changed `BASE_URL` means updating the callback too.
- **Testing on your machine.** GitHub and Slack need an HTTPS URL that reaches port 7060. Use a
  tunnel with a fixed domain (an ngrok static domain, a Cloudflare named tunnel), so the webhook
  URL, the callback URL and `BASE_URL` stay the same across restarts. A tunnel whose URL changes
  each time means updating all three each time.
- **Changing permissions or events later** asks the organization to accept the new permissions on
  the installation before they apply.

## GitHub Enterprise Server

Set `GITHUB_BASE_URL` to the server's root, e.g. `https://github.acme.io`. mitten then calls the API at
`https://github.acme.io/api/v3` and runs the linking flow against that server. Create the App on
that server; everything above applies unchanged. One deployment serves one GitHub instance.

## More than one organization

The App's installation token is looked up per repository owner, so a second organization needs no
code and no new variables, only another installation of the same App. GitHub, however, only lets a
private App be installed on the account that owns it. To install it on a second organization,
either transfer the App to an enterprise account (then visibility can be internal) or make it public.
Background and the trade-offs:
[GitHub App multi-org is blocked by App visibility, not code](solutions/architecture-patterns/github-app-multi-org-blocked-by-app-visibility-not-code.md).

## Checking it works

- **Settings → Developer settings → GitHub Apps → your App → Advanced → Recent Deliveries** lists
  every webhook with mitten's answer: 200 means accepted, 401 means `GITHUB_WEBHOOK_SECRET` does not
  match, and 404 means GitHub is not turned on in mitten's env.
- **Linking:** mitten's **Home** tab in Slack shows *Link GitHub* when linking is on, and "linking
  isn't configured here" when `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` are not set. After
  linking it shows the GitHub username, and your next comment posts under your Slack name.
  A 404 on the authorize page for someone who is not the App's owner: see the [FAQ](faq.md).
- Post a PR link in Slack (see [pr-tracking.md](pr-tracking.md)). The confirmation shows the PR's
  title. If mitten cannot read the PR, it says so: the App is not installed on that repository's
  owner, or the repository is not in the installation's selection.

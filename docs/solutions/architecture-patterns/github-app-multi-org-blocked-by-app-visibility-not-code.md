---
title: "Adding a second GitHub org needs no code — the blocker is GitHub App visibility, not per-owner auth"
date: 2026-08-10
category: docs/solutions/architecture-patterns
module: providers/github
problem_type: architecture_pattern
component: integration
severity: medium
related_components:
  - github_webhook
  - pr_tracking
applies_when:
  - "Someone asks how to onboard mitten to a second GitHub organization"
  - "Auditing whether the GitHub credentials in config are single-tenant"
  - "PRs from one owner never get a title in the tracking ack while another owner's do, and the log says 'Failed to find GitHub App installation for both org and user'"
tags:
  - github-app
  - multi-org
  - installation-token
  - webhooks
---

## Symptom

"The GitHub App works on org A — how do we install it on org B?" reads like a code question, and
the presence of `GITHUB_APP_ID` / `GITHUB_PRIVATE_KEY` / `GITHUB_WEBHOOK_SECRET` as flat singletons
in `.env.example` makes the integration look single-tenant. It is not.

## Root cause / actual shape

mitten's GitHub auth is **already per-owner at runtime**. `getGitHubAppInstallationToken(owner)`
(`apps/bot/src/providers/github/api.ts`) builds one app-level JWT from the single app's
credentials, then resolves the *installation* for that specific owner via
`/orgs/{owner}/installation` with a `/users/{owner}/installation` fallback, and caches the token
under `github_app_token:{owner}` — a per-owner Redis key, so two orgs cannot collide. The caller
derives `owner` from the PR being read rather than from config: `getGithubPr(ref)` splits
`ref.repoPath`, and it is what the GitHub adapter's `getPr` delegates to (used by
`readSnapshot` in `apps/bot/src/services/slack/handlers/pr-tracking.ts` for the tracking ack).

The webhook path has **no org filter at all** — `handleProviderWebhook`
(`apps/bot/src/http/routes/webhooks.ts`) asks the adapter's `verifyWebhook` to check the signature
against the one `GITHUB_WEBHOOK_SECRET`, then enqueues. One app means one webhook URL and one
secret, so a second *installation of the same app* is transparent to the server.

The real constraint is on GitHub's side: **a GitHub App is private by default and can only be
installed on the account that owns it.** Cross-org install requires flipping the app to
"Any account" (Settings → the app → Advanced), or moving it to an enterprise. That is a GitHub
setting, not a deploy change.

## Resolution

Three routes, cheapest first. Establish **whether both orgs sit under one GitHub Enterprise Cloud
account before writing any code** — the answer decides between "no change at all" and a PR.

1. **Enterprise-owned app, `internal` visibility.** Transfer the app from the org to an enterprise
   account the owner belongs to; visibility becomes `internal` automatically, which is installable
   across every org in the enterprise without being public. App ID, private key, client ID/secret,
   webhook URL and secret, permissions, and the **existing org installation** all survive the
   transfer — only installations on personal user accounts are dropped. Zero code change, zero env
   change. The transfer alone installs nothing new, though: the second org still needs an explicit
   install. Requires Enterprise Cloud — enterprise-owned apps do not exist on Team plans.
2. **Make the app public, install on org B.** Zero code, a few minutes, but anyone on GitHub can
   then install it. Hardening is an owner allowlist before enqueuing, not a new secret.
3. **A second app owned by org B.** Cheaper than it first looks. A GitHub App's webhook secret is
   an author-chosen string, so registering the second app with the *same* `GITHUB_WEBHOOK_SECRET`
   leaves webhook verification completely untouched. OAuth account linking is untouched too: GitHub
   App user authorization is not org-scoped, so one client ID keeps serving members of both orgs.
   What actually changes is only credential *selection*: `GithubProviderConfig`
   (`apps/bot/src/config/providers.ts`) gains a second app ID and private key, `resolveProviders`
   reads and validates them, and `getGitHubAppInstallationToken` picks the pair by owner before
   signing the JWT.

Note the scaling axis while comparing: those env vars are **per org, not per repo**. Adding repos to
an existing installation costs nothing — with the installation set to "All repositories" it is
automatic, otherwise it is a click in GitHub's install UI. Only a *third org* would add a third
credential pair, which is the standing argument for routes 1 and 2 over route 3.

## Gotchas worth remembering

- **"Any account" means anyone on GitHub can install it** and start delivering webhooks to the
  endpoint. Blast radius is small — the worker only posts for PRs someone tracked in Slack, matched
  by PR identity — but the clean hardening is an owner allowlist on the payload's repository owner
  before enqueuing, not a new secret.
- **Installing is enough.** Tracking resolves its repos at runtime from tracked-PR rows; nothing is
  keyed on a literal `"owner/repo"` list in config, so a new org needs no config entry to start
  working.
- **A failed installation lookup is an installation-scope error, never a credential error.** When
  `getGitHubAppInstallationToken` logs `Failed to find GitHub App installation for both org and
  user`, the app is not installed on that owner (or the repo was not selected in the installation)
  — the app ID and private key are fine, since the same pair works for the other org. From the
  outside it shows up as a tracking ack with no PR title, because `getGithubPr` returns `null`.
- **Confirm it really is a GitHub App before assuming any of this**, since a legacy OAuth App has no
  installations and none of the above applies. The `.env` tells you without opening GitHub:
  `GITHUB_CLIENT_ID` starting `Iv23li…` is a GitHub App; a legacy OAuth App's client ID is a bare
  20-char hex string.
- The "More than one organization" section of `docs/github-app-setup.md` is the short operator
  version of this page.

# GitLab setup

mitten reads GitLab with two pieces: a **webhook** that brings merge request events in, and an
**access token** that reads an MR's title and state. An **OAuth application** adds optional account
linking. gitlab.com and self-managed GitLab both work.

## 1. The webhook

A group webhook covers every project in the group and its subgroups. In the group, go to
**Settings → Webhooks → Add new webhook**:

| Field | Value |
| --- | --- |
| URL | `https://YOUR_HOST/webhooks/gitlab` |
| Secret token | a long random string, e.g. `openssl rand -hex 32` → `GITLAB_WEBHOOK_SECRET` |
| Trigger | **Merge request events** and **Comments** |
| SSL verification | on |

mitten checks the `X-Gitlab-Token` header against `GITLAB_WEBHOOK_SECRET` and answers 401 when it
does not match.

GitLab sends the secret itself, not a signature, and one secret covers every project, so whoever
holds it could send mitten a made-up event. Before an event on a tracked MR posts, mitten reads its
facts back with the access token (below), and takes every link and person from GitLab's answer: a
comment's author, text and link come from GitLab's copy of the note, a merge, close or reopen must
be in the MR's state history, a pushed commit must be on the MR, and an approval must be on the
approver list or in the MR's activity. An event GitLab contradicts is dropped. Who pushed is the
one fact no API confirms. Keep the secret to the people who add the webhook, and rotate it if it
leaks.

> **Group webhooks need GitLab Premium or Ultimate.** On the Free tier, add the same webhook (same
> URL, same secret, same two triggers) to each project instead, under the project's
> **Settings → Webhooks**.

| GitLab event | mitten posts |
| --- | --- |
| Merge request: new commits pushed | pushed |
| Merge request: merged, closed, reopened | merged, closed, reopened |
| Merge request: approved, approval revoked | approved, removed approval |
| Merge request: a review submitted with **Request changes** | requested changes; the review's text posts as its own comment |
| Comment on a merge request | commented, with the file path for a diff comment |

Opening an MR posts nothing, and neither do system notes. Comments, approvals and pushes from bot
users (project and group access token users, `*_bot`, `*[bot]`) are ignored; a bot's merge, close
or reopen still posts.

## 2. The access token

mitten uses one token, sent as `PRIVATE-TOKEN`, to read
`/api/v4/projects/{path}/merge_requests/{iid}` when someone starts tracking an MR, and that MR, its
notes, commits, approvals and state events to confirm each webhook event on a tracked MR.

- **Group access token** (Premium or Ultimate on gitlab.com; every tier on self-managed): in the
  group, **Settings → Access tokens → Add new token**. Role **Reporter**, scope **`read_api`**.
- **Free tier on gitlab.com**: create a dedicated user, give it the Reporter role on each project,
  and as that user create a personal access token with the `read_api` scope: **Edit profile →
  Access → Personal access tokens → Generate token → Legacy token**.

Put the token in `GITLAB_TOKEN`. `GITLAB_TOKEN` and `GITLAB_WEBHOOK_SECRET` together turn GitLab on.
Set both or neither; one without the other stops boot.

Access tokens expire. When this one does, tracking still works, but the confirmation can no longer
show the MR's title, and events post without being checked against GitLab (the bot logs a warning
for each). The same goes for a project the token cannot see. Rotate it before the expiry date.

## 3. Optional: account linking

Linking lets mitten turn a GitLab username into a Slack `@mention`. Each person links themselves with
`/mitten link gitlab`.

1. Create an OAuth application: in the group, **Settings → Applications** (or under your user's
   **Preferences → Applications**, or, on self-managed, **Admin → Applications**).
2. **Redirect URI**: `BASE_URL/auth/gitlab/callback`, e.g. `https://mitten.example.com/auth/gitlab/callback`.
3. **Confidential**: on. **Scopes**: `read_user` only.
4. Copy the **Application ID** into `GITLAB_CLIENT_ID` and the **Secret** into `GITLAB_CLIENT_SECRET`.
5. Set `ENCRYPTION_KEY` if it is not set already (shared with GitHub linking).

`BASE_URL` must be mitten's public URL with no trailing slash.

## Self-managed GitLab

- Set `GITLAB_BASE_URL` to the instance root, e.g. `https://gitlab.acme.io`. The API is
  `GITLAB_BASE_URL/api/v4`, and linking runs against the same instance.
- If mitten runs on a private network address, GitLab refuses to send it webhooks until an admin
  enables **Admin → Settings → Network → Outbound requests → Allow requests to the local network
  from webhooks and integrations**.
- One deployment serves one GitLab instance.

## Checking it works

- **Settings → Webhooks → Edit → Recent events** shows each delivery and mitten's answer. **Test →
  Merge request events** sends a sample. 200 means accepted, 401 means the secret token does not
  match, and 404 means GitLab is not turned on in mitten's env.
- Post an MR link in Slack (see [pr-tracking.md](pr-tracking.md)). The confirmation shows the MR's
  title. If it says it can't read the merge request instead, the token cannot see that project.

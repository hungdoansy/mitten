<!-- The AI copy of docs/architecture.html: same sections, same facts, diagrams as text. Change both together; see .claude/rules/docs.md. -->

# How mitten syncs pull requests into Slack

Someone posts a GitHub PR or GitLab MR link in Slack; mitten opens a thread under it and posts every
push, review, comment, merge and close into that thread. One bot service, Postgres, Redis, and an
adapter per git host, plus an optional admin console that reads and acts only through the bot. This
page describes the system as built.

Sections: [01 Context](#01-system-context) · [02 Layers](#02-inside-the-bot) ·
[03 Webhook → thread](#03-inbound-event-path) · [04 Slack outbox](#04-posting-to-slack) ·
[05 Tracking from Slack](#05-slack-side-path) · [06 Data model](#06-data-model) ·
[07 Deployment](#07-self-hosting)

## What mitten does

**The sync, and nothing else**

- PR/MR link → Slack thread → event posts
- Three triggers: a link with "review", :mitten:, shortcut
- Verified account linking for mentions
- `/mitten` and `@mitten`: help, status, link, unlink, untrack

**Providers: GitHub and GitLab, behind one interface**

- `ProviderAdapter`, one implementation per host
- gitlab.com, self-managed, and GHES via base URL
- Env-only config; a provider is on when its env group is set

**Running it: one compose file**

- Images on GHCR; Slack app from a manifest
- A one-shot migration runs before the bot
- Optional admin console: health, queues, tracked PRs, channels and users (turn mitten on or off per
  channel and per person), settings, links, usage, setup; it reads and acts only through the bot's
  `/admin` API, and can pause the bot

## 01 System context

**One service between the git hosts and Slack.** Git hosts push webhooks in; mitten reads PR state
back over their APIs. Slack sends messages, reactions and commands in; mitten posts into threads over
the Web API. Everything mitten remembers lives in Postgres (durable) or Redis (queue, cache, locks).

| From | To | What |
| --- | --- | --- |
| GitHub (github.com, GHES) | mitten bot | Webhooks in |
| GitLab (gitlab.com, self-managed) | mitten bot | Webhooks in |
| mitten bot | GitHub, GitLab | Web API: reads PR state |
| Slack workspace | mitten bot | Events and commands (Events API) |
| mitten bot | Slack workspace | Web API: posts into threads |
| mitten bot | Postgres | Prisma: trackings, links |
| mitten bot | Redis | Bull, cache, locks |
| Admin console (optional) | mitten bot | Admin API |
| Admin console (optional) | Slack | Sign-in, Web API |

Inside your deployment: the mitten bot (Express · Bolt · Bull, :7060), Postgres, Redis and the
optional admin console (Next.js, :7061, no database). Outside: GitHub, GitLab and the Slack
workspace.

## 02 Inside the bot

**Three ways in, one core, git hosts behind one interface.** Slack events, `/mitten` commands and the
admin console's `/admin` API all call the same core functions: untracking from the shortcut, the
command or the console runs one `untrack()`. Pause gates every way in, and the audit log records what
admins do from the console. The optional MCP server (`apps/mcp`), an AI assistant's way in, calls
`/admin` exactly as the console does. Every post into a channel goes through the outbox: core modules queue
neutral notices, and the outbox renders and sends them, one at a time per channel (04). On the way
out, git hosts are reached only through `ProviderAdapter`, and Slack only through the Slack sender,
the one module that writes to Slack.

| Layer | Module | What it is |
| --- | --- | --- |
| Ways in | Admin console | `apps/console`, `@mitten/wire` types; calls the Admin API over HTTPS with a JWT |
| Ways in | Slack handlers | message · :mitten: · shortcut |
| Ways in | Command dispatcher | `/mitten` · `@mitten` · one verb table |
| Ways in | Admin API | `/admin` · JWT · admin allowlist |
| Core | Tracking | track · `untrack()` · status |
| Core | Account links | AccountLink · OAuth state |
| Core | Pause | `bot_pause` row · gates every way in |
| Core | Outbox | queue per channel · render · pace |
| Core | Audit log | console actions only |
| Outbound | `ProviderAdapter` (interface) | matchUrls · verifyWebhook · parseWebhook · getPr · oauth |
| Outbound | Slack sender (one client) | the only Slack writer · fails fast |
| Providers | GitHub adapter | App JWT · `/webhooks/github` |
| Providers | GitLab adapter | group token · `/webhooks/gitlab` |

Calls between them:

- Slack handlers → Tracking (track, untrack); Command dispatcher → Tracking (untrack, status) and
  Account links (link, unlink).
- Admin API → Tracking (stop), Pause (pause, resume), Account links (unlink), Audit log.
- Tracking → `ProviderAdapter` (match, getPr) and Outbox (notices); Account links →
  `ProviderAdapter` (oauth).
- Outbox → Slack sender (post) → Slack: the post a user sees.
- The GitHub and GitLab adapters implement `ProviderAdapter` and receive webhooks from outside the
  process.

**The interface**

```ts
// one instance per configured provider; core sees only this
interface ProviderAdapter {
  kind: "github" | "gitlab"
  host: string                         // github.com, gitlab.acme.io …
  matchUrls(text: string): PrRef[]     // links in a Slack message
  verifyWebhook(req: RawRequest): boolean           // route
  parseWebhook(req: RawRequest): ParsedDelivery     // worker
  getPr(ref: PrRef): Promise<PrSnapshot | null>
  oauth?: { authorizeUrl(state: string): string
            exchange(code: string): Promise<LinkedIdentity>
            revoke(token: string): Promise<void> }
}
// PrRef = { kind, host, repoPath, number, url }   repoPath is lowercase, may nest
```

**What stays where: rules this layout enforces**

- Provider SDKs and adapter internals are imported only under `providers/`, enforced by an
  import-fence test
- Slack rendering lives in core; adapters return data, never text
- The console imports no bot code and no database client; it calls `/admin`, enforced by
  `no-direct-data.test.ts`
- A console action and its Slack command run the same function
- Only `slackSender` writes to Slack, enforced by `sender-fence.test.ts`; channel posts reach it
  through the outbox
- A provider is enabled iff its env vars are set; no config file
- Text a GitLab user sees says MR and `group/project!12`
- One contract suite runs against both adapters

## 03 Inbound event path

**From a git-host webhook to a post in the thread.** Two workers, two queue stages. The route only
verifies and enqueues the raw payload, then answers 200; the git host never waits on Slack. The git
worker hands the payload to the adapter, which parses it into neutral events, looks up the threads
tracking that PR, and queues neutral notices in each thread's channel outbox. The outbox worker
renders each one and posts it. Idempotency is keyed on the delivered mark, so a retried notice that
already posted is acknowledged and dropped.

```mermaid
sequenceDiagram
  participant G as Git host (GitHub / GitLab)
  participant R as Webhook route /webhooks/:provider
  participant Q as Bull queues (Redis · marks)
  participant W as Git worker (adapter.parse · fan-out)
  participant O as Outbox worker (1 per channel · render)
  participant S as Slack (via slackSender)
  G->>R: POST webhook
  R->>R: verify
  R->>Q: enqueue raw
  R-->>G: 200
  Q->>W: webhook job
  W->>W: parse · lookup
  W->>Q: notices / thread
  Q->>O: outbox job
  O->>O: render
  O->>Q: rate-limit slot
  opt not paused · no delivered mark
    O->>S: post in thread
    S-->>O: ts
    O->>Q: mark delivered
  end
```

**Neutral events: what an adapter emits**

- `pushed`: GH synchronize · GL MR update with oldrev
- `merged`, `closed`, `reopened`
- `reviewed`: approved, changes requested, commented, unapproved
- `commented`: issue/review comment · GL MR note
- No counterpart on one host? It never fires there.

**Fan-out: notices per thread, in order**

- Lookup: PRTracking by provider + host + repoPath + number, status TRACKING
- Mentions resolved once per event, not once per thread
- Per thread: joined (a first post), the event, then the root badge for merged / closed / reopened,
  all in that channel's outbox

**Failure: safe to retry**

- Bad signature or token → 401, nothing enqueued
- Slack error → Bull retries the notice; the mark prevents double posts
- Rate limit: loop to reserve a slot, never check-then-sleep once
- Paused, or mitten off in that channel → every notice is dropped, never replayed

## 04 Posting to Slack

**Every channel post waits its turn in that channel's outbox.** Anything that posts into a channel
queues a neutral notice: what to say, never how Slack shows it. Each channel has its own queue,
worked one notice at a time, so a thread's posts land in order and a busy channel never holds up
another. The worker renders the notice and sends it through the Slack sender, the only module that
writes to Slack. A reply to the person who asked (an ephemeral, App Home, a DM) skips the queue: they
are waiting.

```text
Producers                          One queue per channel (oldest first)   One at a time
Git worker (joined·event·badge) ─┐ slack-channel-C1: joined, event, reaction
untrack() (shortcut·/mitten·     ├─▶                                   ─▶ Outbox worker: deliverNotice
  console)                       │ slack-channel-C2: untracked, tracked, …   1 paused, or channel off? drop
Tracking handler ("Now tracking")┘                                           2 delivered? skip
                                                                             3 renderNotice
                                                                             4 wait for the slot
                                                                             5 send · mark delivered
                                                                             thread gone → withdraw, stop
                                                                                 │ post
Slack handlers · commands ── replies to the asker, at once ──▶ Slack sender (one client · 2 retries) ─▶ Slack Web API
  (ephemeral · App Home · DM)
```

**Notices: what, never how**

- `event`, `joined`, `tracked`, `untracked`, `reaction`
- Plain JSON: mention tags travel as pairs, not a Map
- Slack layout lives only in `renderNotice`, applied at send time

**Two paths: queued or at once**

- Into a channel or thread → the outbox, paced about 1 s apart
- To the person who asked → the sender at once
- Only `slackSender` writes to Slack, enforced by a fence test

**Keys: posted once**

- Each notice carries its key; `delivered:{key}` after a post
- Event: `{provider}:{delivery}:{channel}:{tracking}`, plus `:joined` or `:reaction`
- Track and untrack keys include when they were queued, so doing it again posts again

## 05 Slack-side path

**How a link becomes a tracked thread.** Any of three triggers runs the same path. Every adapter
gets a chance to claim the links in the message; a link whose host has no configured provider gets
an ephemeral hint rather than silence. Then the access check: mitten must be on in the channel, and
the person must be allowed to track, by their own switch or the console's default for their kind.

```mermaid
flowchart TD
  A["&quot;review&quot; + link · :mitten: · Track shortcut"] --> B["Find PR / MR links<br/>each adapter.matchUrls(text)"]
  B --> C{Any links?}
  C -- NO --> X[Ignore]
  C -- YES --> D{Provider on?}
  D -- NO --> H[Ephemeral hint, stop]
  D -- YES --> E{"May track here?<br/>channel on · person"}
  E -- NO --> N["Note once, stop<br/>first refusal of a guest DMs admins"]
  E -- YES --> F["Snapshot + upsert<br/>getPr(ref) · PRTracking"]
  F --> G["Queue the ack<br/>tracked notice · outbox (04)"]
  G --> T["Tracked: events flow in (03)"]
```

**Triggers: three ways in**

- A top-level message with a link and the word "review", in a channel mitten is on in
- A :mitten: reaction on an older message (custom emoji shipped in `assets/`)
- The Track message shortcut

**Commands: `/mitten` = `@mitten`**

- One parser, one verb table, ephemeral reply to the invoker
- help, status, link github|gitlab, unlink, untrack
- Unknown verb → the verb list, never silence

**Untrack: the way out**

- Untrack shortcut, or `@mitten untrack` in the thread
- Sets status = STOPPED at once; the webhook lookup skips it
- Where someone may not track, or mitten is off in the channel, only the PRs they started
- The 🛑 confirmation goes through the outbox, one per thread
- Rows are kept, not deleted, for audit

## 06 Data model

**Three core tables, all provider-neutral.** A PR is identified by provider + host + repoPath +
number. repoPath replaces owner/repo because GitLab paths nest (`group/sub/project`), and it is
stored lowercase so a lookup never misses on casing. The console adds more: `console_audit_entries`
for its audit log, `bot_pause` for the pause switch, and for access `access_settings`,
`slack_channels`, `slack_users`, `user_activities` and `console_admins`.

| Entity | Fields | Constraints |
| --- | --- | --- |
| AccountLink | id (PK), slackUserId, provider · host, providerUserId · username, accessToken (encrypted) | unique(slackUserId, provider, host); unique(provider, host, providerUserId) |
| PRTracking (the row every event is routed by) | id (PK), channelId · messageTs · threadTs, provider · host, repoPath (lowercase) · number, url (as pasted), status: TRACKING \| PAUSED \| STOPPED, createdBy (slackUserId) | unique(channelId, messageTs, provider, host, repoPath, number); index(identity, status) |
| MessageDelivery | id (PK), provider · deliveryId, eventType · providerEventId, trackingId · channelId · threadTs, slackMessageTs, status · retryCount · error | unique(provider, deliveryId, trackingId) |

Relations: an AccountLink is matched to a PRTracking's `createdBy` by Slack id (0..1 to N); a
PRTracking logs N MessageDelivery rows.

**Redis: keys, snake_case with colon namespaces**

- `bull:*`: the webhook-processing queue, one `slack-channel-{channelId}` outbox per channel (one job
  per notice), and the daily cleanup
- `delivered:{key}`: idempotency marker per notice; an event's key is
  `{provider}:{deliveryId}:{channelId}:{trackingId}`
- `rate_limit:channel:{channelId}`: per-channel Slack throttle
- `tracked_prs:{provider}:{host}:{repoPath}:{number}:{version}`: lookup cache, versioned through
  `cache_version:tracked_prs`
- `thread_participants:{channelId}:{messageTs}`: who has posted in a thread, for "joined the thread";
  180-day TTL
- `delivery_lock:{messageKey}`: short lock around one post · `oauth_state:{nonce}`: single-use linking
  state · `link_nudged:{provider}:{slackUserId}`: one nudge per user
- `channel_off_noted:{channelId}:{slackUserId}`, `user_off_noted:{slackUserId}`: who was told mitten
  is off for them · `approval_dm:{subject}`: admins told once · `channel_touch:`, `user_touch:`,
  `console_admin_seen:`: once-a-minute write throttles

**Durability: Postgres keeps, Redis forgets**

- Postgres: trackings, linked accounts, the delivery log. Back it up
- Redis: queues, markers, OAuth state, cached tokens
- Losing Redis drops queued posts and stops "joined" notices in existing threads, nothing permanent

## 07 Self-hosting

**One compose file on your host.** The published image plus Postgres and Redis run under docker
compose. Slack and the git hosts need to reach mitten over public HTTPS, so a TLS proxy you already
run (Caddy, nginx, a cloud load balancer) sits in front. Config is env only: Slack secrets, then the
`GITHUB_*` and/or `GITLAB_*` block for each provider you turn on.

| Zone | Piece | Details |
| --- | --- | --- |
| SaaS (managed) | Slack | app from manifest |
| SaaS (managed) | GitHub · GitLab | App / group webhook |
| Edge (yours) | TLS proxy | caddy, nginx, any |
| Docker compose (your host) | mitten bot, ×1..n | `ghcr.io/…/mitten` 1.0.0; env: `SLACK_*` · `GITHUB_*` · `GITLAB_*` |
| Docker compose (your host) | Postgres | `postgres` 15.19-alpine |
| Docker compose (your host) | Redis | `redis` 7.4.12-alpine |
| Docker compose (your host) | Admin console (optional) | :7061 via the proxy |

Connections: Slack and the git hosts → TLS proxy over HTTPS:443 → mitten bot over HTTP:7060; the bot
→ Postgres over TCP:5432 and Redis over TCP:6379; the bot → Slack (HTTPS, Web API) and the git hosts
(HTTPS, REST API); the console → the bot over HTTP `/admin`.

**Quickstart: zero to running**

- Create the Slack app from `slack-app-manifest.yml`
- GitHub: create an App · GitLab: group webhook + group token
- Copy `.env.example` → `.env`, fill it in
- `docker compose up -d`; a one-shot migration service runs before the bot

**Env: only secrets and URLs**

- `SLACK_BOT_TOKEN`, `SLACK_SIGNING_SECRET`
- `GITHUB_APP_ID`, `GITHUB_PRIVATE_KEY`, `GITHUB_WEBHOOK_SECRET`, opt. `GITHUB_BASE_URL`,
  `GITHUB_CLIENT_*`
- `GITLAB_TOKEN`, `GITLAB_WEBHOOK_SECRET`, opt. `GITLAB_BASE_URL`, `GITLAB_CLIENT_*`
- `DATABASE_URL`, `REDIS_URL`, `BASE_URL`; `ENCRYPTION_KEY` when any linking is on
- Console: `SLACK_CLIENT_*`, `CONSOLE_SESSION_SECRET`, `SLACK_TEAM_ID`, `BOT_URL`; on the bot, opt.
  `CONSOLE_URL`; on both: `CONSOLE_API_SECRET`, `CONSOLE_ADMIN_EMAILS`

**Scaling: replicas are safe**

- The one schedule, the daily cleanup, is a Bull repeat job, so there is no leader to elect
- Bull spreads jobs; the delivered marker stops double posts
- One replica is plenty for a normal workspace

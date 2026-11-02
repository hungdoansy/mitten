---
paths:
  - "apps/bot/src/services/slack/**"
  - "apps/bot/src/services/access.ts"
  - "apps/bot/src/services/channels.ts"
  - "apps/bot/src/services/approvals.ts"
  - "apps/bot/src/services/rate-limiter.ts"
  - "apps/bot/src/utils/formatters.ts"
---

# Slack

## One dispatcher behind `/mitten` and `@mitten`

`services/slack/commands.ts` holds the verb table (`VERBS`) and the parser. The slash command
(`handlers.ts`) and the mention handler (`handlers/mentions.ts`) only deliver the reply. A new verb
goes in `VERBS`; help, App Home and the mention fallback render from it, so it cannot go
undocumented.

Replies are ephemeral. A slash command answers with Bolt's `respond()`, which uses the command's
`response_url` and works in channels the bot is not in. Use `slackSender.postEphemeral` only where
there is no `respond()` — a mention, a message shortcut, an unconfigured-host hint, the link nudge.

## Messages

- Thread replies use `thread_ts`; never `reply_broadcast`. Set `unfurl_links: false`.
- **Notification text vs channel display.** Slack shows top-level `text` in the channel and uses
  it for notifications. Attachment messages (comments, reviews, pushes) set `text: ""` and carry the summary
  in the attachment's `fallback`; block messages set `text` to the summary.
- **User text is escaped** with `escapeMrkdwn` (`utils/slack.ts`) before it reaches mrkdwn, so a
  PR title or comment cannot ping `<!channel>`. Strip HTML comments (`stripHtmlComments`), truncate
  (`truncateMarkdownContent`), escape, then convert (`formatBodyForSlack`) — truncating escaped
  text can cut an entity. The markdown rules in `utils/markdown.ts` run on escaped text, so every
  `<` they emit is their own; a link they make goes only to `http(s)://` or `mailto:`.
- **Mentions** come from `resolveActor` (`services/mentions.ts`): `<@U…>` only for a linked
  account, otherwise the escaped `@username`.
- Dates shown to people pass `timeZone: "Asia/Ho_Chi_Minh"`; the server runs in UTC.

## One sender, two paths

**Every Slack write goes through `slackSender`** (`services/slack/sender.ts`): posts, ephemerals,
deletes, reactions, App Home, DMs. `services/slack/__tests__/sender-fence.test.ts` fails CI on a
direct `chat.*`, `reactions.*`, `views.*` or `conversations.open` call anywhere else. Its client
retries twice and honors Slack's `Retry-After`; never raise the retries back toward the SDK's
default, which can hold a queue worker for half an hour.

- **A message to one person** calls `slackSender` at once: a reply to whoever asked (an ephemeral,
  App Home, a DM), and the access DMs to admins or to someone turned back on
  (`services/approvals.ts`).
- **A post into a channel or thread** is a notice queued through `enqueueNotice`
  (`services/outbox`), never a direct `slackSender.post`. Its Slack layout lives in `renderNotice`
  (`services/slack/render.ts`); producers never build blocks. See
  [queues](queue-patterns.md).

## Rate limiting

Pacing happens in each channel's outbox, never in the client. `enqueueNotice` delays a notice
behind what is already waiting in that channel, and the worker reserves the per-channel slot
(`services/rate-limiter.ts`, `rate_limit:channel:{id}`) and sleeps for the backoff it is given
(`respectChannelRateLimit` in `services/outbox/worker.ts`) — never check once and post anyway.
The delay is `rateLimit.channelDelay` in `apps/bot/src/config/index.ts`.

## Identity

`SlackService.initialize()` calls `auth.test` and caches the bot's user id; `isMittenBot` matches a
message's `bot_id` against the app id so mitten never tracks its own posts.

## Who may track

Every way into tracking goes through `handleReviewMessage`, which checks, in order: Slack can say
what the channel is and who asked (a failed lookup refuses); mitten is on in the channel
(`isChannelOn`, `services/channels.ts`); the person may track (`personAccess`,
`services/access.ts`: their own switch, else the console's default for members, guests or people
from other organizations). A refusal goes through `recordRefusal` or `noteChannelOff`, which tell
the person once. A new tracking entry point passes `requester` (who asked) when it differs from the
message's author, and never creates a tracking around these checks.

Every Slack untrack asks `untrackLimit` (`services/access.ts`): where the person may not track, or
mitten is off in the channel, it narrows the untrack to the trackings they started. The console's Stop is an admin action and is not
narrowed.

## Scopes

`slack-app-manifest.yml` declares every scope, event and shortcut. `services/slack/__tests__/manifest.test.ts`
fails when code calls a Web API method, registers an event or uses a shortcut id the manifest does
not cover: add the scope there and to the test's method table. A scope or event change needs the
app reinstalled before it takes effect.

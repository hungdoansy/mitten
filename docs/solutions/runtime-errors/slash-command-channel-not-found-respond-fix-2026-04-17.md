---
title: Slash command channel_not_found when using postEphemeral instead of respond()
category: runtime-errors
date: 2026-04-17
module: services/slack
component: service_object
problem_type: runtime_error
symptoms:
  - "A slash command's reply fails with channel_not_found"
  - "The command answers in channels the bot has joined and stays silent everywhere else"
  - "DMs and channels without the bot never get the ephemeral reply"
root_cause: wrong_api
resolution_type: code_fix
severity: medium
tags: [slack-bolt, slash-command, ephemeral-message, response-url, channel-not-found, postEphemeral]
---

# Slash command channel_not_found when using postEphemeral instead of respond()

## What happens

A slash command can be typed in any conversation where the app is installed, whether or not the
bot is a member there. If the handler answers with `chat.postEphemeral`, Slack checks the bot's
access to that channel and, where it has none, rejects the call with `channel_not_found`. The user
sees nothing; the error shows up only in the bot's log.

It hides well. A reply copied from a handler that only ever ran in the bot's own channels works
there every time, and unit tests or a test route never recreate the channel a real invocation comes
from. The first command meant to work anywhere is the one that breaks.

## Why `respond()` works

Each slash command payload carries a `response_url`, a short-lived URL for answering that one
invocation. Bolt's `respond()` posts to it instead of calling the Web API. Slack authorized the
exchange when the user ran the command, so no channel membership is involved.

## In mitten

`/mitten` answers through `respond()` on both paths
(`registerEventHandlers` in `apps/bot/src/services/slack/handlers.ts`):

```ts
const reply = await dispatch({ source: "slash", /* user, channel, args */ }, client)
await respond({ response_type: "ephemeral", text: reply.text })
// and in the catch, wrapped so a failed reply cannot hide the original error:
await respond({ response_type: "ephemeral", text: "❌ Failed to process the command." })
```

This is not academic here. `/mitten status` exists largely for channels the bot is not in:
`runStatus` in `apps/bot/src/services/slack/commands.ts` tells the user mitten is not in the
channel and to invite it. With `postEphemeral`, that message could never arrive in the only place
it is needed.

## Rules

- A slash command replies with `respond({ response_type: "ephemeral", ... })`, in the error path
  too. A catch block that falls back to `postEphemeral` fails for the same reason.
- `slackSender.postEphemeral` is for surfaces without a `response_url` to hand, as listed in
  [api-slack.md](../../../.claude/rules/api-slack.md): a mention, a message shortcut, the
  unconfigured-host hint, the link nudge. A mention can only reach the bot where it is a member, so
  `postEphemeral` is safe there.
- To audit, look for `postEphemeral` inside any `app.command(...)` handler. Unless it targets a
  different user or channel on purpose, replace it.
- A command restricted to the bot's own channels carries this bug unseen; it appears the day the
  restriction is lifted.

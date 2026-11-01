---
title: '"review <PR url>" gets no reply: check whether the event arrived before reading the handler'
date: 2026-08-08
category: integration-issues
module: services/slack/handlers/pr-tracking
problem_type: integration_issue
component: slack_event_handler
symptoms:
  - "Posting `review https://github.com/org/repo/pull/N` in a channel gets no visible answer"
  - "The bot looks healthy: /health is green and the logs show no errors"
  - "Tracking works in public channels but not private ones, or in one workspace but not another"
root_cause: configuration
resolution_type: diagnostic_procedure
severity: medium
related_components:
  - utils/slack
  - services/outbox
tags: [slack, pr-tracking, silent-failure, event-subscriptions, scopes, multi-workspace, triage]
---

# "review \<PR url\>" gets no reply: check whether the event arrived before reading the handler

## The trap

Tracking from a pasted link can stop at many points, and from Slack every one of them looks the
same: no reply. Reading `handleReviewMessage` from the top feels like progress, but about half the
causes live in the Slack app's configuration, where no code reading can reach them.

## Step one: grep the logs

Every listener and gate logs. Search for these strings first:

```
"Slack event received"   "[app.message] received"   "[handlePRLinkMessage]"
"[handleReviewMessage]"  "[app.message] error"
```

`"Slack event received"` comes from the catch-all listener in
`apps/bot/src/services/slack/handlers.ts`, which runs after the pause gate. If none of the strings
appear, Slack never handed the bot the message (or the bot dropped it before any listener), and the
answer is in the left column below. If they appear and then stop, the last one tells you which
skip fired.

| Nothing logged | Logged, then a skip |
| --- | --- |
| The bot is not a member of the channel; Slack sends no message events from channels it has not joined | The message is a thread reply; `app.message` acts only on top-level messages |
| The channel type's scope and event are not both granted (below) | The message is an edit (`message_changed`); `isProcessableMessageSubtype` in `apps/bot/src/utils/slack.ts` passes only plain messages and `file_share` |
| Scopes or events were changed but the app was not reinstalled | `asksForReview` (same file) found no whole word "review" outside the links and mentions |
| The app's Request URL (`/slack/events`) points at a different deploy | No link matched an enabled provider (an unconfigured host gets an ephemeral hint instead) |
| The console has the bot paused: `pauseGate` drops events before any listener, and the pause is a database row, so it survives a restart | Every PR on the message is already tracked |

## The cause we hit

Private channels never delivered anything because the installed app was not subscribed to
`message.groups`. [slack-app-setup.md](../../slack-app-setup.md) always listed it; the live app had
drifted from the doc. Three facts made it slow to find:

- **Scope and event go together, per channel type.** `groups:history` without `message.groups`, or
  the reverse, delivers nothing. Nothing arrives, so nothing is logged, and every server-side
  check stays green.
- **A new scope does nothing until Reinstall to Workspace.** The settings page shows it at once;
  the token in use was issued at the previous install and lacks it.
- **Every workspace is its own install.** The app can sit in a second workspace's sidebar and
  autocomplete `/mitten` while receiving no message events. Check each workspace separately.

## A working bot can still look silent

The "Now tracking" reply goes into a thread under the user's message, not to the channel, so a
collapsed thread reads as "no reply". It also no longer posts inline: `handleReviewMessage` writes
the tracking rows, then queues a `tracked` notice with `enqueueNotice`, and the outbox worker
(`apps/bot/src/services/outbox/worker.ts`) posts it in turn with the channel's other posts. A
backed-up channel or a failing outbox job delays or loses only the reply; the trackings already
exist. When the trackings are missing too, look before the enqueue. Grep for `Failed to post a
notice` or `could not queue the tracking confirmation` to tell the two apart.

The link-account suggestion runs after both and is wrapped in its own try/catch
(`nudgeUnlinkedPoster` in `apps/bot/src/services/slack/link-nudge.ts`), so a Slack error there
cannot undo tracking.

## Related

- [slack-app-setup.md](../../slack-app-setup.md): scopes, events and the per-workspace check
- [Let interactive entry points throw](../conventions/let-interactive-entry-points-throw-swallow-only-in-background-services.md)

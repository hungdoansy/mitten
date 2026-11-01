---
title: "Let interactive entry points throw; swallow only in background services"
module: "slack/commands"
date: "2026-08-07"
category: conventions
problem_type: convention
component: service_object
severity: medium
applies_when: "A service method behind a slash command, shortcut, button, or modal wraps its body in a log-only try/catch, so the handler's own ephemeral-error branch can never fire"
tags:
  - "error-handling"
  - "silent-failure"
  - "slash-commands"
  - "slack"
  - "dead-code"
related_components:
  - "slack"
  - "commands"
---

# Let interactive entry points throw; swallow only in background services

## Context

The case that produced this rule was a slash command whose service method wrapped its whole body —
including the `views.open` call that opened a modal — in a try/catch that only logged and returned.
`views.open` fails routinely: a slow `ack()` expires the short-lived `trigger_id`, and transient
Slack API errors happen. When one hit, the user typed the command and got complete silence: no
modal, no error, nothing saying to retry.

The service was not the only layer with error handling. The `app.command` handler that called it
already had the correct interactive UX — catch, log with `userId`, then `respond()` with an
ephemeral error. That branch existed and read, on review, like the failure path was covered. It
could never fire: the service beneath had already swallowed every exception, leaving a safety net
that was really dead code.

## Guidance

`.claude/rules/service-patterns.md` lets background work swallow: a lookup catches, logs with
context ids and returns a safe default, and a Bull processor logs and drops what a retry cannot fix.
That is right for **background services** — Bull processors, webhook ingestion — where nothing is
waiting on the result and swallowing keeps the rest of the system running. It is wrong underneath an
**interactive entry point**, where "return a safe default" means returning normally while a human
waits for a reply that never comes. There the swallow protects nothing; it deletes the user's only
feedback channel.

The discriminator is not "is this code in a service" — it is **whether a human is synchronously
waiting on the result**.

mitten's interactive surface is built this way. The code a command runs throws, and says so in its
doc comment:

- `dispatch` (`apps/bot/src/services/slack/commands.ts`): "Throws on a database or Slack failure;
  the entry point owns the error reply."
- `untrack` (`apps/bot/src/services/slack/untrack.ts`): "Throws only when the stop itself fails." It
  is shared by the `untrack` verb, the *Untrack PRs* shortcut and the console. Queuing the thread
  confirmation is a best-effort side effect on a durable write, so a failure is logged and left
  ([roll back only on the record's own write failure](rollback-only-on-the-records-own-write-failure-not-a-best-effort-side-effect.md)).

Each entry point owns exactly one catch, and that catch tells the user. The `/mitten` handler in
`apps/bot/src/services/slack/handlers.ts`:

```ts
app.command(COMMANDS.MITTEN, async ({ ack, command, respond, client }) => {
  await ack()
  try {
    const reply = await dispatch({ source: "slash", /* … */ }, client)
    await respond({ response_type: "ephemeral", text: reply.text })
  } catch (error) {
    logger.error("Error handling /mitten command", { error, userId: command.user_id })
    try {
      await respond({ response_type: "ephemeral", text: "❌ Failed to process the command." })
    } catch {
      // Avoid masking the original error
    }
  }
})
```

The *Track PRs* and *Untrack PRs* shortcuts in
`apps/bot/src/services/slack/handlers/pr-tracking.ts` follow the same shape, ending in a
`postEphemeral` of "❌ Failed to track PRs. Please try again." or "❌ Failed to untrack PRs. Please
try again."

One check when deleting an inner catch to get here: the keys it logged must still be diagnosable on
the surviving outer catch — see
[carry inner-catch log context to the outer catch](carry-inner-catch-log-context-to-the-outer-catch.md).

## Why This Matters

A routine, expected failure turns into a user-visible dead end with zero signal. The user cannot
tell whether the bot is broken, whether the command was even received, or whether retrying would
help — and whoever they complain to has nothing to debug from but "nothing happened".

The deeper cost is architectural. **A catch at an inner layer that makes an outer layer's catch
unreachable is a specific, findable smell**: two try/catch layers wrapping the same call chain,
where the outer one can never receive anything. It survives review precisely because the outer
handler looks right in isolation. When you see nested catches, ask whether the outer one is
reachable.

## When to Apply

Keep the background convention (catch and log, then a safe default or a rethrow for Bull to retry)
for:

- Bull queue processors and webhook ingestion, where nothing in the request path waits on
  business logic
- private helpers invoked only from the above, with no interactive caller

Let the error propagate for:

- `app.command` handler bodies and whatever they call before `respond()` — `dispatch` and every
  verb's `run`
- `app.shortcut` and `app.action` handlers, where the user expects an immediate visible result
- `app.view` submit handlers, where `ack({ response_action: "errors", ... })` or a follow-up
  message is the feedback contract

Rule of thumb: if the call chain terminates in `ack()` + `respond()` / `postEphemeral` / a modal the
user is staring at, do not swallow in the code underneath — let the handler's own catch produce the
message. If it terminates in a Bull processor or a webhook with no synchronous feedback obligation,
keep the convention.

## What Not to Generalize

The rule is "make the user-facing failure path reachable", not "remove every try/catch reachable
from a handler". Two local catches inside interactive code are correct, because each still
produces an answer the user sees:

- **A best-effort sub-read with a meaningful degraded answer.** `runStatus` in `commands.ts`
  catches a failed `conversations.info` and reports "❔ Could not check whether mitten is in this
  channel", then still answers the rest of `status`. The user is told what could not be checked.
- **A primary action that reports its own outcome.** `unlink` (`apps/bot/src/services/linking.ts`)
  returns `"failed"` rather than throwing, and both callers — `runUnlink` and the unlink button in
  `apps/bot/src/services/slack/handlers/account-link.ts` — turn that into "❌ Failed to disconnect
  your … account. Please try again." A result type the caller must branch on is as reachable as a
  throw.

What both avoid is the original bug: a catch whose only output is a log line, between a user and
the handler that knows how to answer them.

## Testing

Assert the propagation, not just the happy path: make the database or Slack mock reject inside a
verb and expect `dispatch` (or `untrack`, when the stop fails) to reject, so a future "defensive" catch added inside
it goes red. `commands.test.ts`'s "still answers status when the membership lookup fails" covers
the opposite, deliberate case — the degraded answer.

## Related

- [Roll back only on the record's own write failure](rollback-only-on-the-records-own-write-failure-not-a-best-effort-side-effect.md)
  — the other carve-out from the same blanket rule, for best-effort side effects that ride on a
  durable write.

The common meta-rule: swallow-and-return-default is the default for fire-and-forget work, and must
be overridden wherever a human synchronously reads the outcome or a downstream mechanism depends on
the failure being visible. `.claude/rules/service-patterns.md` records this carve-out alongside the
blanket rule, so the exception is visible where engineers read the rule first.

---
title: "A context key named `timestamp` replaces the log's own time; never reuse a name the pipeline owns"
date: 2026-08-08
category: conventions
module: logging
problem_type: logic_error
component: logger
symptoms:
  - "Several log lines from one request carry the exact same millisecond"
  - "A log's date is when a Slack message was posted, not when the line was written"
  - "An HTTP status logged as `status` shows up as the log level instead"
root_cause: reserved_field_collision
resolution_type: convention_addition
severity: high
related_components:
  - "apps/bot/src/utils/logger.ts"
  - "apps/bot/src/utils/__tests__/logging-convention.test.ts"
  - "apps/bot/src/services/slack/handlers.ts"
tags: [logging, winston, timestamp, reserved-keys, silent-data-loss, guardrail]
---

## Symptom

A log export showed four lines in a row (a Slack event logged twice, two lines each) all stamped
with one identical millisecond. You could not order them, and you could not tell a redelivered
event from one handled twice.

## Cause

The context object of a logger call is merged into the record before any format runs.
`winston.format.timestamp()` only sets `timestamp` when the field is empty (in logform's
`timestamp.js`), so a caller who passes `timestamp` keeps theirs and the write time is never
recorded.

The Slack event handler logged the message's `ts` as `timestamp`. A JSON log pipeline takes the
record's date from that field, so every line about one Slack message got that message's posting
time, and a retried delivery, carrying the same `ts`, looked identical to the original. Nothing
threw: the value was a valid time, just the wrong one, which is why it went unnoticed.

The fix at that site was a rename. Today `services/slack/handlers.ts` logs `slackTs`.

## It is a class of bug

The record is shared by your keys and the pipeline's. Every name the pipeline sets is a name a
context key can clobber, or be clobbered by. In mitten that set is:

| Key | Set by | Reusing it |
| --- | --- | --- |
| `timestamp` | `format.timestamp()` | your value becomes the log date; the real one is lost |
| `message` | the log message | winston appends your value to the message (`... [object Object]`) |
| `level`, `status` | winston; `structuredFormat` copies level into `status` | your value is overwritten by the level |
| `name` | `structuredFormat`, when it folds a hoisted stack | consumed into `error.kind` |
| `service`, `env`, `version`, `hostname` | `defaultMeta` in `utils/logger.ts` | breaks service and replica tagging |
| `host` | not set by mitten; log pipelines read it as the origin host | the record looks like it came from another machine |

`error` and `stack` are reserved as well, but for a different reason; see
[log the raw error under the error key](log-raw-error-under-the-error-key-guard-by-position-not-spelling.md).

Sweeping for the whole set instead of just `timestamp` turned up far more hits. `status` was the
common one: `{ status: response.status }` reads fine at the call site, and the stored record shows
`status: warn`, which looks normal, so nobody misses the 403 that was never logged. One call even
passed a whole Slack message object as `message`, corrupting the log line and losing the object.

## The rule

Namespace domain values: `slackTs`, `httpStatus`, `reactionName`, `queueName`. `CLAUDE.md`
§ Logging lists the reserved names.

## The guard

`apps/bot/src/utils/__tests__/logging-convention.test.ts` holds them in `PIPELINE_KEYS` and its
`no-pipeline-keys` rule fails on any of them used as a **top-level** key of a logger call's context
object. Because the scanner blanks string contents and comments first and splits the call's
arguments by bracket depth:

- a single-line call is checked the same as a multi-line one;
- a reserved word inside the message (`logger.info("status: ok", ...)`) is not a key;
- a nested value (`{ stats: { status: "healthy" } }`) is a different field and passes;
- a shorthand key (`{ status }`) is caught like `status: x`.

It is a separate rule from `error-passed-through` on purpose. That one finds candidates by an
`error:`/`stack:` key and judges the value; this one asks whether a key name is taken. Sharing the
first rule's anchor would have meant never looking at other key names at all, which is exactly how
the `timestamp` sites stayed invisible to CI in the first place.

## Related

- [Log the raw error under the error key](log-raw-error-under-the-error-key-guard-by-position-not-spelling.md):
  the `error`/`stack` half and how the scanner works.
- [Route library logs through winston](route-library-logs-through-winston-never-stdout.md): the
  other way app logs drop out of a log query, by skipping winston.
- `CLAUDE.md` § Logging.

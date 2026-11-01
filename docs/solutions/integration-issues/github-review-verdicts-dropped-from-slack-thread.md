---
title: GitHub review verdicts other than approval never reached the Slack thread
date: 2026-07-11
category: integration-issues
module: providers/github
problem_type: integration_issue
component: background_job
symptoms:
  - "\"Request changes\" on a tracked PR posted nothing in its thread"
  - "A summary-only review was missing while its inline comments showed up"
  - "Looked random; it followed whether the reviewer wrote inline notes or a summary"
root_cause: logic_error
resolution_type: code_fix
severity: medium
related_components:
  - utils/formatters
  - services/outbox
tags: [github-webhook, pull-request-review, changes-requested, event-filtering, slack]
---

# GitHub review verdicts other than approval never reached the Slack thread

## What went wrong

Only approvals made it into a tracked PR's thread. A reviewer who picked **Request changes**, or
left a top-level summary as a plain review, produced no post. If they had also written inline
notes, those notes arrived (they come as separate `pull_request_review_comment` deliveries), which
made the verdict's absence look like flaky delivery. It was not: the event was thrown away while
the payload was being mapped, long before the outbox or any rate limit saw it.

## Why

A `pull_request_review` delivery varies along two independent fields:

| Field | Values | Question it answers |
| --- | --- | --- |
| `review.state` | `approved`, `changes_requested`, `commented`, `dismissed` | Is this verdict worth a post? |
| `action` | `submitted`, `edited`, `dismissed` | Is this a new review or a re-fire of an old one? |

The mapper looked only at the state, and only at one value of it, so every other verdict fell
through to "no event". Fixing the state alone would have opened a second bug: GitHub re-sends the
event with `action: "edited"` when the reviewer edits the summary, carrying the same state, so the
verdict would post twice.

There is a third case. A review made only of inline notes arrives as a `commented` review with an
empty body, alongside one `pull_request_review_comment` per note. The notes post themselves; the
empty wrapper must not post a blank verdict next to them.

## The rule

For a GitHub webhook, decide on **both** the action and the resource state, and list every state
you post on. A catch-all "otherwise nothing" hides the cases nobody thought about.

## In mitten

`eventsOf` in `apps/bot/src/providers/github/webhook.ts` turns the delivery into a neutral
`reviewed` event:

- anything but `action === "submitted"` returns no event;
- `approved` and `changes_requested` always post;
- `commented` posts only when `body` is a non-blank string. The check is `typeof body ===
  "string"` before `.trim()`, so a payload whose body has the wrong type is dropped instead of
  throwing in the git worker;
- `dismissed` returns no event.

The `reviewed` event then takes the normal route: a notice in the channel outbox, rendered by
`formatReviewed` in `apps/bot/src/utils/formatters.ts`, which picks the header emoji and wording
from its `VERDICTS` table.

`apps/bot/src/providers/github/__tests__/webhook.test.ts` ("reviews") pins the drop paths as well
as the posting ones: `changes_requested` and a `commented` review with a body map to `reviewed`;
an `edited` re-fire, a dismissed review, a blank or non-string `commented` body all map to nothing.
When you add a state or event type, add its drop case there too.

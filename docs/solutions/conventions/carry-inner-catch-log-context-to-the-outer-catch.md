---
title: "Deleting an inner catch to fail loud drops its log context — carry the fields to the outer catch"
module: "services"
date: "2026-08-07"
problem_type: convention
component: background_job
severity: low
applies_when:
  - "Removing a swallow-to-empty catch so a read-path error propagates to the caller's outer catch"
  - "Collapsing two try-catch layers into one in a service whose logs are searched by context key"
tags:
  - "error-handling"
  - "logging"
  - "observability"
  - "fail-loud"
related_components:
  - "providers"
  - "logger"
---

# Deleting an inner catch to fail loud drops its log context

## Context

A catch that swallows a read failure to an empty value (`return []`, `return null`) is often the
bug — it turns "could not check" into "nothing there". The fix is to delete it and let the error
reach the caller's outer catch. That deletion has a second effect the diff does not show: the
deleted catch's **log context** goes with it.

The case that produced this rule deleted a swallowing catch in a since-removed report service. The
inner catch had logged the query parameters (which repo, which filter) beside the error; the
surviving outer catch had only ever needed to describe its own scope, so it logged the Slack
channel and nothing else. After the change, read failures still reached the logs — but no longer
said what was being read. The diff read as pure deletion, and the regression only surfaced in
review.

## Guidance

When you delete a catch, treat its context keys as part of the contract you are removing, not as
incidental noise. Before deleting, list the flat keys it logged; after deleting, confirm each one
either still appears on the surviving outer catch or is genuinely redundant there. Add the missing
ones.

The PR read behind the tracking ack is the shape to aim for. The provider reads do **not** catch:
`getGithubPr` (`apps/bot/src/providers/github/api.ts`) and `getMergeRequest`
(`apps/bot/src/providers/gitlab/api.ts`) return `null` only for the definite "cannot see it"
answers (404/403) and throw on anything else, with nothing but the HTTP status in the message. The
one catch that covers them, `readSnapshot` in
`apps/bot/src/services/slack/handlers/pr-tracking.ts`, carries the identifying field:

```typescript
async function readSnapshot(ref: PrRef): Promise<PrSnapshot | null> {
  try {
    return (await adapterFor(ref.kind)?.getPr(ref)) ?? null
  } catch (error) {
    logger.warn("Could not read a PR for the tracking ack", { error, prUrl: ref.url })
    return null
  }
}
```

If an inner catch were ever added back to either provider read and then removed again, this is the
check: whatever it logged (`prUrl`, the repo path, the host) must be on the survivor.

An outer catch that absorbs an inner one covers a strictly wider failure surface than before, so its
context has to be the union of what those paths need to be diagnosable, not just what its original
narrower scope needed.

## Why This Matters

Flat context keys are what make a log record filterable. The error itself still arrives after the
collapse — the formatter in `apps/bot/src/utils/logger.ts` folds it into `error.{kind,message,stack}`
regardless — so nothing looks broken. What is lost is the ability to filter: which PR, which repo,
which of several targets the failing run was for. That loss only shows up later, during an
incident, when the key you want to filter on is not on the record.

This is the specific way the loss hides: the fail-loud change is a *deletion*, and a reviewer
scanning a deletion asks "was this catch load-bearing?" (no — that is the point of the change)
rather than "did this catch log anything the survivor doesn't?" The two questions have different
answers.

## When to Apply

- Deleting a `catch` that logged context keys, so the error propagates upward.
- Merging two catch layers into one.
- Any change where a `logger.error` / `logger.warn` call site disappears and another one starts
  covering its failure modes.

Not applicable when the deleted catch logged only `{ error }` with no context keys — there is
nothing to carry.

## Examples

Before — two layers, each with scope-appropriate context:

```typescript
// inner: knows what it was reading
catch (error) {
  logger.error("Error fetching items", { error, repoPath, label })
  return []          // ← the false "all clear" being removed
}

// outer: knows the Slack destination
catch (error) {
  logger.error("Error sending report", { error, channelId })
}
```

After — one layer, context unioned:

```typescript
catch (error) {
  logger.error("Error sending report", { error, channelId, repoPath, label })
  return false
}
```

## Related

- [Log the raw error under the error key](log-raw-error-under-the-error-key-guard-by-position-not-spelling.md) — why the error value itself must stay unstringified
- [An absent 'latest' pointer is unknown, not a negative](absent-state-pointer-is-unknown-not-a-negative.md) — the companion rule on why a swallowed read is unsafe to gate on

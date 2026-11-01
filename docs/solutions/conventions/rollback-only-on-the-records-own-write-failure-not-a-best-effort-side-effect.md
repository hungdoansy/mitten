---
title: "Roll back only on the record's own write failure, never on a best-effort side effect"
module: "linking"
date: "2026-08-13"
problem_type: convention
component: service_object
severity: high
applies_when: "An operation persists or removes one durable record and also fires best-effort side effects (a token revocation at the host, a confirmation DM, a home-tab repaint), and a failure in one of them could unwind or misreport the whole operation"
tags:
  - "error-handling"
  - "rollback"
  - "side-effects"
  - "slack"
  - "interactive-entry-point"
  - "discriminated-union"
related_components:
  - "linking"
  - "oauth"
  - "slack"
---

# Roll back only on the record's own write failure, never on a best-effort side effect

## Context

An operation that writes one durable record and then does several other things tends to grow a
single try/catch around all of it, and a single verdict: any exception means "it failed". That makes
the strictest step set the policy for every step. A cosmetic side effect that throws — a DM that
cannot be delivered, a home tab that cannot be repainted — then unwinds, or is reported as, a failure
of the record itself.

The case that produced this rule was a submission flow that persisted a record and then ran three
side effects; a refused cosmetic one rolled the whole submission back and told the user to try again.
A user whose cosmetic step always failed could never complete the flow at all. The fix that preceded
it had been right that the failure must be *reported*, and wrong to make *reported* and *fatal* the
same lever.

## Guidance

**1. Decide per step what justifies undoing — or failing — the operation, not "any exception in
this function".**

Account linking and unlinking in mitten each have one durable step and the rest best-effort:

- **Unlink** (`unlink` in `apps/bot/src/services/linking.ts`) revokes the token at the host, then
  deletes the `accountLink` row. The revocation has its own catch and only logs `Failed to revoke a
  token at the host`; the delete is the outcome. A host that is down or rejects the revocation must
  not block the local disconnect.
- **The unlink button** (`apps/bot/src/services/slack/handlers/account-link.ts`) acts on the delete's
  result alone — "A failure here — and only here — means it did not happen" — and wraps the App Home
  repaint and the ephemeral confirmation in their own catches, because "the disconnect already
  happened, so these failing is not a failed disconnect."
- **The OAuth callback** (`handleOAuthCallback` in `apps/bot/src/http/routes/oauth.ts`) shows the
  failure page only when `completeLink` throws — the code exchange or the row write. The DM and
  home-tab repaint that follow go through `slackService.sendConnectionSuccessMessage`
  (`apps/bot/src/services/slack/index.ts`), which catches internally: "Best effort: the link already
  holds."

This is the "someone synchronously reads the outcome" split from `.claude/rules/service-patterns.md`,
applied one level deeper. An interactive entry point should let its *critical* write throw so the
handler can tell the user; that does not mean every side effect it triggers should.

**2. Make a result mean one thing; widen it before a caller has to guess.**

`unlink` returns a union rather than a boolean:

```typescript
export type UnlinkResult = "revoked" | "already_disconnected" | "failed"
```

`already_disconnected` covers both "there was no link" and a double click whose second delete finds
the row already gone (Prisma `P2025`); `failed` is an unexpected database error, and only it produces
"❌ Failed to disconnect your … account. Please try again." A boolean would have had to fold the
double click into either a false failure or a silent success.

Note what `revoked` does *not* say: it is returned after the local delete whether or not the host
accepted the revocation (`linking.test.ts`: "still disconnects locally when the host rejects the
revocation"). Today no caller reacts differently, so one value is enough. The moment a caller needs
to tell the user "the token may still be live at the host — revoke it there", that is a second
meaning, and it belongs in its own field or value rather than being inferred from `revoked`.

**3. A rollback's own success is a claim to be earned, not assumed.**

When an operation does have compensating steps, run each in its own try/catch so one failure never
blocks the others, and **return whether every step succeeded**. The outage that killed the operation
is the one most likely to kill the cleanup, so "Nothing was applied, try again" is often false — and
a user who resubmits into a half-applied state can be locked out a second time. Branch the
user-facing copy on the rollback's actual result.

## Why This Matters

Both defects share a shape: a signal that existed (a side effect failed; a rollback did not finish)
is compressed into one bit or dropped before it reaches the person who could act on it. One bit is
enough right up until two kinds of success, or two kinds of failure, need different handling — at
which point every caller either guesses or is silently wrong. Widening to a union costs a line at
each call site and turns the ambiguous case into a type error.

Making "reported" and "fatal" one lever is the related mistake. It feels like a single decision — how
seriously do we take this failure? — but it is two: does the user need to know, and does the whole
operation need to unwind.

## When to Apply

- An entry point performs one durable write plus several best-effort side effects, and a cosmetic
  failure could propagate far enough to undo or misreport the durable write.
- A function about to return `boolean` for "did this work" has more than one reason to return
  `false` — or more than one reason to return `true` — that a caller would react to differently.
  Widen it before the first caller ships.
- A compensating rollback has multiple independently-guarded steps: report whether all of them
  succeeded rather than treating "the rollback function returned" as "the rollback worked."
- Before hardening a failure path to fatal, check whether reporting alone satisfies the original
  complaint, and whether the path has a retry behind it. A one-shot interactive path usually does
  not.

## Examples

**Wrong** — one catch for the whole flow, so a refused DM reads as a failed link:

```typescript
try {
  username = await completeLink(provider, code, slackUserId)
  await sendDm(slackUserId, `Connected as @${username}`)   // throws → "Connection Failed"
} catch (error) {
  res.status(500).send(failurePage)
}
```

**Right** — the failure page is scoped to the durable step; the DM is best effort and logs its own
failure, as `handleOAuthCallback` does:

```typescript
try {
  username = await completeLink(provider, code, slackUserId)
} catch (error) {
  logger.error("Account linking failed", { error, provider, slackUserId })
  res.status(500).send(failurePage)
  return
}
await slackService.sendConnectionSuccessMessage(slackUserId, provider, username) // catches internally
res.send(successPage)
```

## Related

- [Let interactive entry points throw, swallow only in background services](let-interactive-entry-points-throw-swallow-only-in-background-services.md)
  — the default this refines: an entry point that mixes one critical write with cosmetic ones needs
  a per-step decision, not one policy for the whole handler.

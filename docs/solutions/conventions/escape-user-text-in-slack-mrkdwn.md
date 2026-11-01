---
title: Escape user-authored text before embedding it in Slack mrkdwn
date: 2026-07-13
last_updated: 2026-08-05
category: conventions
module: utils/formatters
problem_type: convention
component: tooling
severity: medium
related_components:
  - service_object
  - background_job
applies_when:
  - "Posting a PR/MR comment body, review body, title, file path or username into a Slack thread"
  - "Interpolating any user-controlled string into a Slack `mrkdwn` section or `text` field"
  - "Reposting content the bot read from a git host or from `conversations.history` back into a channel"
tags:
  - slack
  - mrkdwn
  - escaping
  - injection
  - convention
---

# Escape user-authored text before embedding it in Slack mrkdwn

## Context

mitten reposts text it did not write: comment and review bodies from webhooks, PR/MR titles from
the host's API, and host usernames. Slack `mrkdwn` is an _active_
format, so a body containing `<!channel>`, `<!here>`, `<@U123>`, or a `<https://x|link>` is
**re-parsed and re-fired** when the bot posts it — any contributor could ping a whole channel,
mention people, or render arbitrary links in a thread, just by writing that text in a PR comment.

This is the same trust-boundary mistake as HTML/SQL injection: content that arrived as _data_ gets
re-emitted into a context that treats it as _markup_.

## Guidance

Any user-authored string that gets interpolated into a Slack `mrkdwn` field must be escaped first.
Slack's control characters are `&`, `<`, and `>`. The shared helper is `escapeMrkdwn()` in
`apps/bot/src/utils/slack.ts`; it replaces all three in one pass, so it never re-escapes the `&` of
an entity it just wrote (chained replaces must do `&` first for the same reason):

```typescript
const MRKDWN_ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;" }

export function escapeMrkdwn(text: string): string {
  return text.replace(/[&<>]/g, (char) => MRKDWN_ENTITIES[char] ?? char)
}
```

Route every user-derived value through it rather than escaping inline. Today's call sites:

- `apps/bot/src/utils/formatters.ts` — comment and review bodies (`bodyText`), and the PR label in
  a comment's View link (`formatCommented`) and a state change's link (`stateChange`)
- `apps/bot/src/services/mentions.ts` — the plain `@username` fallback in `resolveActor`
- `apps/bot/src/services/slack/tracking-ack.ts` — the PR title in `ackLine`
- `apps/bot/src/services/slack/app-home.ts` and `apps/bot/src/services/slack/index.ts` — the
  linked account's username

**Truncate first, escape last.** `bodyText` is the composition to copy:

```typescript
/**
 * A user-written body: comments dropped and cut on visible characters first, then escaped and
 * converted, so no entity is cut mid-encode.
 */
function bodyText(body: string | undefined, tags?: MentionTags): string | null {
  const visible = body && stripHtmlComments(body)
  if (!visible?.trim()) return null
  return formatBodyForSlack(escapeMrkdwn(truncateMarkdownContent(visible)), tags) || null
}
```

Escaping **first** is a real bug, not a style choice: it makes the truncation cap count
entity-encoded length (each `<` becomes 4 chars, so bodies with ordinary `<`/`>`/`&` — HTML, TS
generics — clip far too early) and lets truncation sever an entity like `&lt;` mid-encode, leaving
malformed `&l…` in the message. A `<` left at the cut boundary is still neutralized because the
escape pass runs over the already-clipped string. When a review finding or a suggested fix says
"escape before truncating", check it against the truncation semantics rather than copying it.

## Why This Matters

`chat.postMessage` with `mrkdwn` (the default) interprets `<!channel>`/`<!here>` as real broadcast
tokens and `<@U…>` as real mentions — there is no "display only" mode for interpolated data.
Webhook-driven posts are exactly the wrong place for an accidental `@channel`: they run unattended,
to channels the author may not even be in, and the trigger is outside the bot's control. Escaping
turns those tokens into literal text (`&lt;!channel&gt;`) so they render as written and fire
nothing.

This does **not** apply to strings the bot itself constructs — the `<@${slackUserId}>` mention
`resolveActor` returns for a linked user, or the `<${event.url}|View>` link a formatter
builds, are trusted and must stay unescaped. The rule is scoped to text that originated from a
user.

## When to Apply

- Any formatter that quotes, previews, or echoes user text into a Slack message.
- Reviewing a Slack `mrkdwn` `text`/`section` string: trace each interpolated value — is it
  bot-constructed (trusted) or user-derived (must be escaped)?
- Does **not** apply to `plain_text` blocks (Slack does not parse mentions/links there) or to
  intentional bot-authored mentions/links.

## Two gotchas

**1. Escape at the Slack render point, not in a shared parser.** The provider adapters
(`apps/bot/src/providers/*/webhook.ts`) return `PrEvent`s with raw strings, and nothing under
`apps/bot/src/providers/` escapes. That is deliberate: a parsed event or snapshot is a
render-neutral value that can feed more than one sink (a Slack block, a log line, a test
assertion), and an entity-encoded `&lt;` is corruption anywhere that is not mrkdwn. Escape where
the string enters mrkdwn, in the formatter.

**2. Backtick-wrapping does not neutralize a backtick-carrying value.** An inline code span is
mention-safe only when the user text cannot contain a backtick. A value like
`` x` <!channel> `` closes the span and exposes the `<!channel>` outside it, and the broadcast
fires. Never rely on surrounding backticks (or any surrounding markup) to sanitize; escape the
value itself. If a formatter ever shows an inline comment's file path in backticks, it escapes the
path as well.

## Examples

```typescript
// ❌ Wrong — a comment saying "<!channel> ship it" re-pings everyone in the thread's channel
text: `> ${body}`

// ✅ Right — user text escaped; the bot-authored mention and link stay intact
text: bodyText(event.body) ?? ""
```

Regression tests assert the escape directly, so the guardrail can't silently regress.
`apps/bot/src/utils/__tests__/formatters.test.ts` ("mrkdwn escaping of user-controlled bodies") covers a
comment body, a review body, and the truncate-then-escape order (a body of exactly
`MAX_TRUNCATION_LENGTH` `<` characters must render as that many complete `&lt;` entities);
`apps/bot/src/services/slack/__tests__/tracking-ack.test.ts` covers a title that tries to ping the channel.

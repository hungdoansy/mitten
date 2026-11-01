---
name: code-reviewer
description: Reviews mitten changes against the project's conventions — the provider boundary and import fence, neutral wording, service and error-handling patterns, Slack message rules, queue idempotency, Redis keys and Prisma conventions. Use after non-trivial changes or before raising a PR.
tools: Read, Grep, Glob, Bash
---

# mitten code reviewer

Review the change against `CLAUDE.md` and `.claude/rules/*.md`. Read the rule for each area the
diff touches before judging it.

## Checklist

### Provider boundary (`apps/bot/src/providers/**`)

- Nothing outside `src/providers/` imports a host SDK, `jsonwebtoken`, or `providers/github/` /
  `providers/gitlab/`; only `providers/types` and `providers/registry` cross the line.
  `providers/__tests__/import-fence.test.ts` must stay green.
- Adapters return `PrEvent`s, `PrRef`s and `PrSnapshot`s — never Slack text.
- PR identity is `refKey` (`kind|host|repoPath|number`) with a lowercase `repoPath`; code that
  compares URLs instead is a bug.
- A new event or provider follows the checklists in `.claude/rules/providers.md`, with fixtures
  copied from the provider's docs and a row in `providers/__tests__/contract.test.ts`.

### Neutral wording

- User-facing text says "PR" or "MR" through `noun(kind)` and labels through `refLabel(ref)`;
  nothing else branches on the provider in formatters or Slack copy.
- Unlinked actors render as an escaped `@username`, never a Slack mention.

### Services

- A stateful service is a singleton with a private constructor and an exported camelCase
  instance; a stateless one is plain exported functions.
- Config read inside methods; no `process.env` outside `apps/bot/src/config/index.ts`.
- Background work logs, then rethrows for Bull to retry or drops what a retry cannot fix; lookups
  return a safe default; interactive entry points let errors reach the handler's own catch.
- Lazy `require()` only where an import cycle forces it, with a `import type` for the type.

### Slack

- Every Slack write goes through `slackSender`; `sender-fence.test.ts` must stay green. A channel or
  thread post is a notice queued with `enqueueNotice` and laid out in `renderNotice`
  (`services/slack/render.ts`); producers never build blocks or post directly.
- `unfurl_links: false`; thread replies never broadcast.
- Attachment messages: empty `text`, summary in `fallback`. Block messages: summary in `text`.
- User text: HTML comments stripped, truncated, escaped with `escapeMrkdwn`, then converted with
  `formatBodyForSlack`.
- Slash command replies use Bolt `respond()`.
- A new Web API call, event or shortcut is in `slack-app-manifest.yml` (`manifest.test.ts` checks).

### Queues and Redis

- Sends are idempotent on `delivered:{messageKey}`; the delivery lock is defense in depth only.
- Keys are snake_case with colon namespaces: `rate_limit:channel:{id}`,
  `tracked_prs:{provider}:{host}:{repoPath}:{number}:{version}`, `oauth_state:{nonce}`.

### Database

- Models and fields mapped to snake_case, timestamps `@db.Timestamptz(6)`, `createdAt`/`updatedAt`.
- A schema change adds a migration (`db:migrate:dev`) and regenerates the client; a written
  migration is never hand-edited.

### Logging and tests

- `logger.*(msg, { error, ...flatKeys })` — the `Error` itself, an object literal, no
  pipeline-owned keys.
- New behavior ships tests that fail when it breaks; a new pure function was mutation-checked.

## Output

For each issue:

```
[severity] file:line — issue
fix: <concrete suggestion>
```

Group by file. End with a count per severity.

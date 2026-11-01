---
title: "Hand the caught value to the logger as `{ error }`, and enforce it with an allow-list that sees every call shape"
date: 2026-08-07
category: conventions
module: logging
problem_type: convention
component: tooling
symptoms:
  - "Error records in the log pipeline have `error.message` but no `error.kind` or `error.stack`"
  - "An Error logged under another key serializes as `{}`"
  - "A log message carries the error text glued onto it, so it never groups"
root_cause: inadequate_documentation
resolution_type: tooling_addition
severity: high
related_components:
  - "apps/bot/src/utils/logger.ts"
  - "apps/bot/src/utils/__tests__/logging-convention.test.ts"
  - "apps/bot/src/utils/__tests__/logger.test.ts"
  - ".claude/rules/service-patterns.md"
tags: [logging, winston, structured-logging, error-tracking, guardrail, allow-list, jest, lint-alternative]
---

## The rule

Inside a catch, log the caught value untouched, under the key `error`, in an object literal:

```ts
} catch (error) {
  logger.error("Failed to post a notice", { error, noticeKey: key, channelId })
}
```

`structuredFormat` in `apps/bot/src/utils/logger.ts` reads the field named `error`. A real `Error`
becomes `error.{kind,message,stack}`, which is what error-tracking views group and title by. Each
way of breaking the rule loses something:

| Call | What the record ends up with |
| --- | --- |
| `{ error }` with an `Error` | kind, message and stack |
| `{ error: error.message }` or any stringify | message only; kind and stack are gone before the formatter runs |
| `{ reason: error }` | `{}`: `message` and `stack` are non-enumerable and `name` sits on the prototype, so `json()` sees nothing |
| `logger.error("Failed:", error)` | splat appends the error text to `message`; the formatter can only rebuild kind and stack from what winston hoisted, never `error.message` |

The positional form is the worst of these: every record's message becomes unique, so pattern
grouping in the log pipeline stops working, and a query on `error.message` finds nothing. The
formatter still handles it (the last branch of `structuredFormat`, tested in `logger.test.ts`) only
so a stray one does not lose its stack.

So "pass it raw" and "call it `error`" are a single rule. If you need the text for a decision, take
it into a local and still log the value: see `.claude/rules/service-patterns.md` § Errors.

## Why prose was not enough

The rule was in `CLAUDE.md`, and most catch blocks broke it anyway. The example in the rules file,
the one people and agents actually copy, showed the stringified form. A rule demonstrated in code
beats a rule stated in prose. Sweeping the call sites and fixing the example are both needed, and
neither keeps the pattern from coming back. A guard does.

## The guard: `logging-convention.test.ts`

oxlint has no `no-restricted-syntax` (configuring it fails with "rule not found"), so the check is
a Jest test that reads every `.ts` file under `apps/bot/src` (skipping tests and generated code)
and fails naming file and line. It counts as a gate only because CI runs `pnpm test` on every pull
request; a source-scanning test in an ungated suite would be decoration.

How the scanner works today:

1. **Mask first.** `maskSource` blanks comments and the insides of strings, template literals and
   regexes, keeping offsets and newlines. A rule broken inside a comment or a log message is not a
   violation, and a quote inside a regex cannot derail the parse.
2. **Find each call and split its arguments.** `loggerCalls` matches
   `logger.debug|info|warn|error|verbose(` and splits the argument list at top-level commas by bracket depth, so a call spread over many
   lines by the formatter is read whole.
3. **Run three rules on each call:**
   - `object-literal-context`: the second argument must start with `{`. This catches the
     positional `logger.error("...", error)`, and it keeps every context key visible to the other
     two rules, which a prepared `meta` variable would hide.
   - `error-passed-through`: the value of any `error:` or `stack:` key, nested or spread included,
     must pass `handsOverUntouched`: a bare name or dotted member path (`error`, `err`,
     `result.reason`) not ending in `.message`, `.stack` or `.name`.
   - `no-pipeline-keys`: no top-level key the pipeline owns; see
     [the timestamp write-up](winston-timestamp-meta-key-overwrites-the-log-time.md).

A line containing `logging-convention-exempt: <reason>`, or the line just below one, is skipped. No
bot source uses it today.

## Two lessons about writing scanners

**Allow-list the correct shape instead of banning bad ones.** The first versions banned spellings:
the `instanceof Error ? ... : String(...)` ternary, then `.message`, then helper calls like
`errMsg(error)`, then shapes wrapped across lines. Each review found another (`error?.message ??
...`, `(error as Error).message`, `error["message"]`, a template string). A ban list is only as
complete as the last review. Defining what *is* allowed, a passthrough, rejects every
transformation at once, including ones nobody has written yet. Scoping the scan to logger calls is
what makes a strict allow-list affordable: the many legitimate `error:` fields in HTTP responses
and return values never enter it.

**An allow-list only covers what its anchor reaches.** The value check finds candidates by an
`error:` key. The positional call has no key, so dozens of them passed CI while the value check
looked airtight. Hardening the value match could never have found them; it took a separate rule
anchored on the argument list. When you build a scanner, ask separately what its anchor never
visits.

The scanner's own cases sit at the bottom of the same file (`describe("the scanner")`): accepted
passthroughs, each rejected spelling, code outside a logger call, comments, the exemption marker.
Before trusting a change to it, also break one real call site, watch the suite go red on that line,
and revert.

## Related

- [A `timestamp` meta key overwrites the log time](winston-timestamp-meta-key-overwrites-the-log-time.md):
  the third rule in the same scanner.
- [Route library logs through winston](route-library-logs-through-winston-never-stdout.md): why a
  Prisma `LogEvent` goes under `prismaMessage`, not `error`.
- [Prove a new lint rule fires before trusting it](prove-a-new-lint-rule-fires-before-trusting-it.md):
  the mutation check, generalized.
- [Exclude Markdown from oxfmt, enforce format in CI](exclude-markdown-from-oxfmt-enforce-format-in-ci.md):
  another convention that only held once CI enforced it.
- `CLAUDE.md` § Logging and `.claude/rules/service-patterns.md` § Errors state the rule.

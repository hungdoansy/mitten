---
title: A knip "unused export" is usually live — verify internal usage before deleting
category: conventions
module: tooling
tags:
  - dead-code
  - knip
  - refactoring
  - exports
  - dependencies
  - module-resolution
problem_type: convention
date: 2026-07-29
last_updated: 2026-08-09
applies_when: Running a dead-code or dependency audit (knip, ts-prune, a repo-audit ticket) and deciding what is safe to delete
---

## Context

A dead-code scan (`npx knip`, ts-prune) over a TypeScript source tree reports "unused exports",
"unused exported types", "unused files" and "unused dependencies". Taken at face value the list reads
as a pile of deletable symbols. In the scan that produced this rule, cross-checking each hit against
actual usage showed almost all of them were **live** — reported because they had no *external*
importer, not because they were unreferenced. Of 46 hits, 2 symbols and 1 dependency were actually
removable.

## Guidance

Treat a knip / ts-prune "unused export" as a question, not a verdict. Before deleting a flagged
symbol, count its references **inside its own defining file**:

```bash
rg -cw symbolName apps/bot/src/path/to/defining-file.ts   # 1 means definition only
rg -nw symbolName apps/bot/src apps/bot/scripts docs       # who else references it
```

- **Two or more inside the file** (definition plus at least one call) → the symbol is live; the
  tool only means "nothing *outside* this file imports it." The correct cleanup is at most to drop
  the `export` keyword — **never** delete the logic. For singleton-pattern service files
  (`export class X` beside `export const x = X.getInstance()`) the class export is intentionally
  public for typing; leave it.
- **One inside the file and zero references elsewhere** → genuinely dead, safe to delete.

This codebase dispatches internally, which is exactly why such tools over-report. Today's
examples, each with no importer outside its own file (tests aside) and each live:

- `formatCommented`, `formatReviewed`, `formatPushed` in `apps/bot/src/utils/formatters.ts` —
  reached only through `formatEvent`'s switch.
- `getGitHubAppInstallationToken` in `apps/bot/src/providers/github/api.ts` — called only by
  `getGithubPr` in the same file.
- `isBot` in `apps/bot/src/providers/github/webhook.ts` and `isGitlabBot` in
  `apps/bot/src/providers/gitlab/webhook.ts` — called by their own parsers.
- `CacheService`, `RedisService`, `QueueService`, `SlackService`, `RateLimiterService` — singleton
  class exports.

Also cross-check the false-positive and false-negative classes these tools produce:

- **Documented dev scripts.** `apps/bot/scripts/test-slack.ts` has no importer, so it reads as an
  unused file — but it is a manual debug tool, run by hand. Grep the path across `docs/`,
  `CONTRIBUTING.md` and `package.json` scripts before deleting.
- **Symbols only their own tests reference.** `isPermanentAuthError` (once in `apps/bot/src/utils/slack.ts`,
  since deleted) and `verifyAndParseWebhookBody` (`apps/bot/src/providers/github/webhook.ts`) appeared
  once in their defining file and otherwise only in their `*.test.ts`. A tool that treats test files
  as entry points will *not* flag them, yet no production code called them. The internal count catches what
  the scan misses; exclude tests from the "who else" grep when deciding.
- **`@types/*` that the runtime package may or may not bundle.** See below.

### `@types/*` removal: check the resolution mode, not just the `.d.ts`

"The runtime package bundles its own types" is only half an argument. Which *field* delivers those
types decides whether TypeScript ever sees them, and that depends on the consuming project's
resolution mode:

| `moduleResolution` | Honors `exports` map | Falls back to |
| --- | --- | --- |
| `node16` / `nodenext` / `bundler` | yes — `exports.*.types` wins | top-level `types`/`typings` |
| classic `node10` (the default when `module: commonjs` and no `moduleResolution`) | **no — ignored entirely** | top-level `types`/`typings`, then a `.d.ts` sibling of `main` |

`apps/bot/tsconfig.json` sets `"module": "commonjs"` and no `moduleResolution`, and
`tsconfig.base.json` says so in its `$comment`: this package is **node10**, so any argument resting
on a dependency's `exports` map does not apply. Before deleting:

1. Read the consuming project's `module` / `moduleResolution` — not the audit's claim about it.
2. Under node10, look for a top-level `types`/`typings` field, or a `.d.ts` next to whatever `main`
   points at. **If neither exists, the `@types` package is load-bearing — reject the finding.**
3. Remove it and prove it: `pnpm typecheck` plus `pnpm test`.

Both outcomes exist in `apps/bot/package.json` today. `bull` declares a top-level
`"types": "./index.d.ts"`, so it needs no `@types/bull` under node10. `express` 4 ships no
`types` field and no `.d.ts` at all, so `@types/express` is load-bearing however confidently an
audit calls it redundant.

Build `packages/*` and generate the Prisma client **before** typechecking a fresh clone or
worktree — see [fresh worktree needs install and db:generate](../developer-experience/fresh-worktree-needs-install-and-db-generate-before-checks.md).
Otherwise an ungenerated client throws a screen of unrelated errors that read as a failed proof.

## Why This Matters

Deleting on a scan hit alone would strip live code — in this repo, every per-event formatter and
the installation-token exchange — because it is reached by internal dispatch rather than cross-file
import. A scan tool sees the module boundary, not the call graph inside the module. The verification
step (an internal-reference count) is what separates the few truly dead symbols from the many that
only *look* dead.

## When to Apply

Any time a dead-code detector reports "unused export/type/file/dependency." The scan is the
candidate generator; the internal-usage check is the gate. High-confidence deletes are only the
symbols with zero production references anywhere (including inside their own file) and dependencies
proven redundant by a clean typecheck.

It applies equally to an audit *ticket* that arrives pre-justified. A finding that already states its
own reason is the easiest kind to accept without checking — and the reason is what you are checking.
A proposal to drop an `@types` package "because the package's `exports` map provides types" can be
right for the wrong reason under node10, passing only because a top-level fallback happened to exist;
the same wording would break the build for a package that ships types only through `exports`.

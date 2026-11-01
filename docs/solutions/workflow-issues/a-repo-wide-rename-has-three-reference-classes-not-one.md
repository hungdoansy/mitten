---
title: "A repo-wide rename has three reference classes, and a single regex corrupts two of them"
date: 2026-09-13
category: docs/solutions/workflow-issues
module: tooling
problem_type: workflow_issue
component: tooling
severity: medium
applies_when:
  - "Renaming or moving many source files at once (a naming-convention migration, a directory reshuffle)"
  - "Sweeping docs/ to update paths after a rename"
  - "A rename passed tsc and the full suite but something still broke"
  - "A path has a production default that every test mocks or injects past"
resolution_type: process_change
tags:
  - rename
  - refactor
  - naming-convention
  - jest-mock
  - docs-drift
  - kebab-case
  - test-coverage-gap
---

## Context

The rule comes from a kebab-case migration that renamed dozens of files and rewrote the imports of
dozens more. `tsc --noEmit` was clean before the work was actually finished, twice — which is the
point of this note.

## Three classes of reference, only one of which the compiler sees

**1. Typed imports.** `import { untrack } from "@/services/slack/untrack"`. A missed one fails
`tsc` instantly. This is the safe class and it is the one people plan for.

**2. Untyped path strings.** `jest.mock("@/services/slack/untrack")` and
`jest.requireActual("@/providers/github/urls")` (both in
`apps/bot/src/services/slack/handlers/__tests__/review-message.test.ts`) take a path as a plain string
literal. Nothing type-checks it. A stale one does not fail the build — it fails at runtime inside
the test that depends on it, and only if that test actually runs the mocked path. The same hazard
covers any runtime-resolved path:

- `apps/bot/src/config/index.ts` loads the workspace `.env` from
  `path.resolve(__dirname, "../../../../.env")` — a fixed depth that is right only while the file sits
  where it does.
- `apps/bot/scripts/test-slack.ts` finds its env file at `path.resolve(__dirname, "../../..", envFile)`.
- `apps/bot/package.json`'s `db:*` scripts pass `--schema node_modules/@mitten/db/prisma/schema.prisma`.

Grep for the old basename **as a quoted string**, not just as an import specifier, and do it after
the imports are green — that is exactly when it looks finished.

**3. Prose in docs.** Two sub-kinds that a regex cannot distinguish:

- A **live pointer** — a source path cited in `CLAUDE.md`, `.claude/rules/`, `README.md` or `docs/` —
  must track the current tree.
- A **historical record** — a dated plan or write-up, and any mention of a file that no longer
  exists — must keep describing the tree as it was.

A blanket rewrite of the second kind produced a path no commit ever contained: the old name had
since been split into a directory, and the regex mechanically kebab-cased it anyway. Deleted modules
hit the same trap. Inventing a path is strictly worse than leaving a stale one — a reader greps the
invented name and finds nothing, with no clue whether the doc or the tree is wrong.

## A green suite is not evidence, when every test bypasses the default

Class 2 has a sharper form worth naming on its own. When a path has a production default and every
test replaces it, **no test ever evaluates the default**.

The `.env` path above is the live example. `apps/bot/src/config/__tests__/index.test.ts` mocks `dotenv`
outright — correctly, so a developer's local `.env` cannot leak into the tests — which means the
`"../../../../.env"` string is never exercised by the suite. Move `config/index.ts` one directory
deeper and every test stays green, while `pnpm dev` stops finding the `.env` and boot fails with
`Missing required environment variables`. The comment above that line warns about the cwd-relative
variant of the same failure — "a cwd bug wearing a credentials error's clothes"; a stale depth looks
identical.

That is the general shape: a seam introduced for testability (a mock, an injected option) makes the
production default the one branch the tests never take. The failure is silent twice over — nothing
type-checks the string, and the symptom shows up somewhere else entirely.

The fix is one assertion that the default resolves, deliberately separate from the behavioral tests
— for a fixed-depth root, that the resolved directory contains a file only the workspace root has
(`pnpm-workspace.yaml`). Mutation-check it: change the depth, watch it go red, change it back. Any
mocked-or-injected path with a default deserves the same — assert the default is real, even when
you cannot execute it.

## Resolution

Sweep in that order — imports, then path strings, then docs — and for docs restrict prose rewrites to
paths that exist in the tree **today** (`git ls-files`), skipping archival directories outright. Then
diff the added lines and `git log --all -- <path>` anything unfamiliar.

## Gotcha worth remembering

`git config core.ignorecase` is `true` on macOS/APFS, so a **case-only** rename (`States.tsx` →
`states.tsx`) silently no-ops through `git mv` — it needs a two-step through a temp name. A rename
that also inserts a hyphen is a real rename and is unaffected, which is why most of a migration's
renames can work while exactly one does not.

Related: [oxlint filename-case checks only the first dot-segment](../conventions/oxlint-filename-case-checks-only-the-first-dot-segment.md),
[removing a config layer: sweep every surface](../conventions/removing-a-config-layer-sweep-every-surface.md),
and the convention itself in `.claude/rules/file-naming.md`.

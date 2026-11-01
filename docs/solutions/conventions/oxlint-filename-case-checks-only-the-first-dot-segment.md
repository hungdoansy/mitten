---
title: "unicorn/filename-case grades only the first dot-segment, so cli.startOne.test.ts passes"
date: 2026-09-13
category: docs/solutions/conventions
module: tooling
problem_type: convention
component: tooling
severity: low
applies_when:
  - "Enforcing a filename convention (kebab-case) across the workspace with oxlint"
  - "A file with a multi-part name like foo.barBaz.test.ts slips past the lint rule"
  - "Deciding whether to turn on multipleFileExtensions for unicorn/filename-case"
resolution_type: config_change
tags:
  - oxlint
  - filename-case
  - kebab-case
  - naming-convention
  - lint-config
  - config
---

## Context

mitten source filenames are kebab-case (`rate-limiter.ts`). The enforcement mechanism is
`unicorn/filename-case`, which **oxlint 1.59 already ships** — no ESLint, no new dependency,
no custom scan test in the style of `apps/bot/src/utils/__tests__/logging-convention.test.ts`.

## The gotcha

By default the rule grades **only the segment before the first dot**. Verified against this
repo's own `node_modules/.bin/oxlint`:

- `BadName.ts` → error, "Rename the file to 'bad-name.ts'" ✓
- `cli.startOne.test.ts` → **clean**. The rule looked at `cli`, stopped, and never saw
  `startOne`.

Setting `multipleFileExtensions: false` makes it grade every segment and it then correctly flags
`cli.startOne.test.ts` — but that same setting also starts grading `jest.config.cjs` and
`jest.setup.cjs`, where the middle segment is a deliberate qualifier (which file of Jest's this is),
not a word in a compound name. Turning it on to catch one file would either produce two false
positives or force an `ignore` list that has to be maintained forever.

## Resolution

Leave `multipleFileExtensions` at its default in `.oxlintrc.json`, rename the one offender by
hand, and treat the convention as broader than what the rule can prove. The blind spot is
recorded in `.claude/rules/file-naming.md` so the next multi-segment filename gets named
right by a human rather than waved through by CI.

## Second gotcha, unrelated to oxlint

`git config core.ignorecase` is `true` on this macOS/APFS checkout. A case-only rename
(`States.tsx` → `states.tsx`) silently no-ops through a plain `git mv`; it needs a two-step
through a temp name. Renames that also insert a hyphen (`ReminderList.tsx` →
`reminder-list.tsx`) are real renames to git and are unaffected.

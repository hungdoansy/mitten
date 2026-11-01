---
title: "Watch a new oxlint rule reject a probe before trusting it; accepted config can enforce nothing"
date: 2026-08-09
last_updated: 2026-11-01
category: conventions
module: tooling
problem_type: convention
component: tooling
symptoms:
  - "a rule added to .oxlintrc.json lints clean, but violations still reach review"
  - "oxlint raises no error on a rule option it does not implement"
  - "a disable comment looks needed, but removing it changes nothing"
root_cause: unverified_guardrail
resolution_type: config_change
severity: medium
related_components:
  - oxlint
tags:
  - oxlint
  - lint-rules
  - guardrails
  - verification
---

# Watch a new oxlint rule reject a probe before trusting it

## The trap

oxlint covers only part of ESLint's rules, and it accepts config it does not act on: an
unimplemented rule, or an unimplemented option of an implemented one, parses fine and reports
nothing. "The config loaded" and "the rule runs" are separate facts, and `oxlint --rules` only
answers the first (it lists rules, not which options are wired).

A clean lint run cannot tell them apart when the rule lands in the same change that fixed every
existing violation. A live rule and a dead one both print `Found 0 warnings and 0 errors`.

## How it showed up

After moving every internal relative import to the `@/` alias, two rules were tried to keep `../`
from coming back. `no-restricted-imports` with a `patterns` group was the wider net (it would also
ban `./`); `import/no-relative-parent-imports` bans parent imports only. Against a file written
to break both, the oxlint of the day flagged the parent import and ignored the `patterns` group.
The wider rule was dropped; `.oxlintrc.json` carries the narrow one.

Re-run on oxlint 1.59.0 (2026-11-01), the `patterns` group does fire. Support moves between
releases, which is a second reason to probe: a rule that was dead may now work, and the reverse
can happen on an upgrade.

## The rule

Before committing a lint rule or a disable comment, make it fail once.

1. **Rule:** lint a throwaway file that breaks it. No error naming the rule means it is not
   enforced.
2. **Disable comment:** remove the comment and lint again. If nothing changes, the comment was
   doing nothing and the rule may not be active.

```bash
mkdir -p apps/bot/src/probe
printf 'import { config } from "../config"\nexport const p = config\n' > apps/bot/src/probe/x.ts
pnpm exec oxlint apps/bot/src/probe/x.ts   # expect no-relative-parent-imports
rm -r apps/bot/src/probe
```

Prefer a narrow rule you have watched fire over a broad one you have not. A rule that looks like
cover but is not makes people stop watching for the regression.

## In mitten

- `.oxlintrc.json` enables `import/no-relative-parent-imports` and
  `unicorn/filename-case`; the latter has its own blind spot, see
  [filename-case checks only the first dot segment](oxlint-filename-case-checks-only-the-first-dot-segment.md).
- The two sanctioned parent imports carry a reason after `--`:
  `apps/bot/src/utils/logger.ts` (reads `../../package.json` for the log `version`) and
  `packages/db/src/index.ts` (reaches the generated Prisma client outside `src/`). Removing the
  comment from `logger.ts` brings the error back, so the suppression is real.
- oxlint reads both `eslint-disable-*` and `oxlint-disable-*`. The repo has no ESLint, but every
  suppression is spelled `eslint-disable`; keep it that way so one `rg eslint-disable` finds all.

Related: [exclude Markdown from oxfmt, gate formatting in CI](exclude-markdown-from-oxfmt-enforce-format-in-ci.md).

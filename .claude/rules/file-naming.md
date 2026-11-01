# File Naming

**Every file in this workspace is kebab-case.** `rate-limiter.ts`, `tracking-ack.ts`,
`app-home.test.ts`. Directories too: `services/slack/handlers/`, except Jest's `__tests__/`. React
components too: `apps/console/src/app/(admin)/threads/thread-filters.tsx` exports `ThreadFilters`. The
linter grades file names, not directories, so the `__tests__` exception costs it nothing.

`snake_case` is this repo's **data-layer** convention and never reaches the filesystem — Redis keys
(`rate_limit:channel:{id}`), Bull job names (`process_webhook`), Postgres tables and columns.
`camelCase` and `PascalCase` are for **identifiers inside** a file, not for the file.

## Enforced by oxlint

`.oxlintrc.json` carries `"unicorn/filename-case": ["error", { "case": "kebabCase" }]`. It ships
with oxlint 1.59 — no extra dependency, no bespoke scan test. `pnpm lint` and CI
both fail on a violation, and the error names the correct filename.

**The rule grades only the segment before the first dot.** `cli.startOne.test.ts` passes it clean:
oxlint reads `cli`, stops, and never sees `startOne`. The option that closes the gap
(`multipleFileExtensions: false`) also starts grading the middle segment of `jest.config.cjs`
and `jest.setup.cjs`, where that segment is a deliberate qualifier rather than a word in a
compound name — so turning it on trades one miss for two false positives plus a permanent `ignore`
list. It stays off. **Name multi-segment files by hand and by eye**: every dot-separated segment is
kebab-case, `cli.start-one.test.ts`. Full reasoning:
[oxlint filename-case checks only the first dot-segment](../../docs/solutions/conventions/oxlint-filename-case-checks-only-the-first-dot-segment.md).

## Renaming an existing file

`git config core.ignorecase` is `true` on macOS/APFS, so a **case-only** rename
(`States.tsx` → `states.tsx`) silently no-ops through a plain `git mv`. Go through a temp name:

```bash
git mv src/States.tsx src/__tmp.tsx && git mv src/__tmp.tsx src/states.tsx
```

A rename that also inserts a hyphen (`ReminderList.tsx` → `reminder-list.tsx`) is a real rename to
git and needs no dance.

After any rename, sweep for the filename as a **string**, not just as an import: `jest.mock()` and
`jest.requireActual()` take module paths as literals that no typechecker validates, so a missed one
fails at runtime inside a test rather than at `tsc`. `docs/` and `.claude/rules/` cite source paths
in prose and also need updating.

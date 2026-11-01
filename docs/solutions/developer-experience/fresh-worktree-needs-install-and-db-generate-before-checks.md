---
title: "A fresh .claude worktree fails tsc with phantom Prisma errors until pnpm install + db:generate run"
date: 2026-08-07
problem_type: developer_experience
track: bug
category: developer-experience
module: packages/db
component: test-harness
tags:
  - prisma
  - git-worktree
  - typescript
  - pnpm
  - build-setup
symptoms:
  - "tsc --noEmit reports: Cannot find module '@mitten/db' or its corresponding type declarations"
  - "A cascade of TS7006 'Parameter implicitly has an any type' errors in files the branch never touched"
  - "Jest: 'Test suite failed to run — Cannot find module '@mitten/db'' in suites that touch the database, while pure suites pass"
  - "Building packages/db fails with: Cannot find module '../generated/client'"
  - "Before pnpm install, an npx-resolved tsc passes while jest reports 'No files found in <worktree>'"
resolution_type: environment_setup
---

# A fresh `.claude` worktree fails tsc with phantom Prisma errors until `pnpm install` + `db:generate` run

## Problem

A fresh checkout — a worktree under `.claude/worktrees/<name>`, a new clone, a `git archive`
extract — starts with no `node_modules`, no generated Prisma client, and no compiled `packages/*`.
Running the typecheck there produces a wall of errors in files the branch never touched, and the
first one blames `@mitten/db`. The errors look like a broken change; they are missing build steps.

## Symptoms

After `pnpm install` alone, from `apps/bot`:

```
src/database/prisma.ts(1,29): error TS2307: Cannot find module '@mitten/db' or its corresponding type declarations.
src/database/prisma.ts(54,26): error TS7006: Parameter 'event' implicitly has an 'any' type.
src/services/cache.ts(131,42): error TS7006: Parameter 'pr' implicitly has an 'any' type.
src/services/slack/handlers/pr-tracking.ts(435,54): error TS7006: Parameter 'tracking' implicitly has an 'any' type.
```

Jest splits the same way: a pure suite like `apps/bot/src/utils/__tests__/formatters.test.ts` passes, while
`apps/bot/src/database/__tests__/prisma.test.ts` fails to run with `Cannot find module '@mitten/db'`.

Building `packages/db` before generating fails one step earlier:

```
src/index.ts(15,15): error TS2307: Cannot find module '../generated/client' or its corresponding type declarations.
```

The tell that this is environmental, not a code defect: the errors land in services unrelated to the
branch's diff, and every one of them traces back to a Prisma-typed value losing its type.

## What Didn't Work

- **Reading the flagged files.** The TS7006 lines are correct as written — the implicit `any` is the
  *consequence* of an unresolvable client, not a defect at that line. Chasing the reported line
  numbers finds nothing.
- **Running the checks before `pnpm install`.** This is worse than an outright failure: `npx`
  silently resolves `tsc` and `jest` from the **parent** repo's `node_modules` when the worktree
  sits inside it, so `tsc --noEmit` can exit 0 against the parent's client while the worktree is
  still empty. A green typecheck at that moment means nothing.

## Solution

Immediately after entering a fresh checkout, before running any check, from the repo root:

```bash
pnpm install
pnpm --filter @mitten/db db:generate
pnpm --filter "./packages/*" run build
```

The order matters: `packages/db/src/index.ts` re-exports `../generated/client`, so its build needs
the generated client first, and `apps/bot` (and the console, through `@mitten/wire`) needs the
built `dist/`. CI (`.github/workflows/ci.yml`)
runs the same three steps before typecheck, test and build.

Then the usual gates behave:

```bash
pnpm typecheck
pnpm test          # inside .claude/worktrees/: pnpm test -- --watchman=false
pnpm check:fix
```

## Why This Works

The Prisma client is *generated*, not committed. `packages/db/prisma/schema.prisma` sets the
generator's `output` to `../generated/client`, so `prisma generate` writes it into
`packages/db/generated/` (gitignored) — per-checkout state, not restored by `pnpm install` alone.
`apps/bot` then resolves `@mitten/db` through that package's compiled `dist/` (its `main` and
`types`), which also does not exist until `packages/*` is built.

Until both exist, `PrismaClient` and every model type are missing, so `prismaClient.<model>.findMany()`
returns an unresolved type. Under `noImplicitAny`, every callback parameter built from those rows
degrades to `any`, which is why missing setup produces errors spread across services that share
nothing but a Prisma query.

This is the same reason `apps/bot`'s `build` script runs `db:generate` before `tsc` — running `tsc`
directly skips that path.

The pre-install green typecheck is an `npx` resolution artifact: with no local `node_modules`,
`npx` walks up the directory tree and finds the parent repo's binaries. `tsc` then checks the
worktree's sources against the parent's packages and passes. Jest, whose `rootDir` resolves to the
worktree, correctly reports it can find nothing there. **A passing `tsc` alongside "No tests found"
is the signature of an un-installed worktree, not of working code.**

## Prevention

- **Treat install, generate and build as part of entering a checkout**, not as steps you reach for
  once something breaks. "Any schema change is followed by `db:generate`" understates it: a *new
  checkout* needs it too, with no schema change involved.
- **Never trust a check that ran before `pnpm install` finished.** If `ls node_modules` fails in the
  worktree, no green result from `npx <tool>` is about the worktree.
- **When tsc errors appear in files outside your diff, suspect the build environment before the
  code.** Read the *first* error, not the loudest — the `@mitten/db` TS2307 is the cause; every
  TS7006 below it is fallout.

---
title: "Keep oxfmt off Markdown, and let CI be the formatting gate"
date: 2026-07-24
last_updated: 2026-11-01
category: conventions
module: tooling
problem_type: convention
component: tooling
symptoms:
  - "a format pass leaves diffs in docs/*.md with no code change: *word* becomes _word_, tables re-padded"
  - "generated Prisma output shows up in lint or format results after a directory move"
  - "a global core.hooksPath makes prek refuse to install a repo hook"
root_cause: config_error
resolution_type: config_change
severity: medium
related_components:
  - oxfmt
  - github-actions
tags:
  - oxfmt
  - formatting
  - markdown
  - ci
  - ignore-patterns
---

# Keep oxfmt off Markdown, and let CI be the formatting gate

## Why Markdown is excluded

oxfmt formats Markdown as well as code. Run with no config, it turns `a *b* c` into `a _b_ c` and
pads every table column. Docs here are written by hand (and by agents) without passing through
it, so the first repo-wide `oxfmt --write .` used to sweep up weeks of that drift into one noisy
diff that hid any real change.

Prose diffs should show only prose changes, so `.oxfmtrc.json` lists both `docs` and `**/*.md` in
`ignorePatterns`. The cost: nobody formats Markdown for you. Wrap lines at about 100 characters
by hand, matching the files around you. With the repo config, `oxfmt --check CLAUDE.md` reports
no target files, which confirms the exclusion.

## CI is the gate

There is no commit hook. `.github/workflows/ci.yml` runs `pnpm run format` (`oxfmt --check .`) and
`pnpm run lint` on every pull request, and `release.yml` calls the same workflow before it
builds images. Run `pnpm check:fix` before committing so CI has nothing to say.

A prek hook used to run the same checks locally. It was removed (`318c1b8`): it fired only on
machines with prek installed, which made a second and uneven path to a check CI already owns.
If you add a local hook later on a machine with a global `core.hooksPath`, do not unset the
global path to make `prek install` work; git honors one hooks directory, so have the global
dispatcher call `prek run` when the repo has a `.pre-commit-config.yaml`.

How the two workflows share one job without cancelling each other:
[a reusable check workflow must not share its caller's concurrency group](reusable-check-workflow-must-not-share-its-callers-concurrency-group.md).

## Ignore patterns break silently when files move

The same `ignorePatterns` list sits in `.oxfmtrc.json` and `.oxlintrc.json`. A pattern with a
slash is anchored to the config's directory; a bare name matches at any depth. When the bot moved
under `apps/bot/`, an anchored `src/generated` stopped matching and the generated Prisma client
started getting linted and reformatted. Both files now use `**/src/generated` and
`**/generated`. A bare `lib` entry was dropped for the opposite reason: it would also have hidden
`apps/console/src/lib/`, where the auth guards live, from both tools while every check stayed
green.

After moving directories, test each pattern both ways: a path it must skip, and a path it must
not.

## Editor

`.vscode/` is gitignored; `.vscode.example/` holds the shared settings. They point the default
formatter at `oxc.oxc-vscode` and turn format-on-save off for Markdown.

Related: [watch a new lint rule fire before trusting it](prove-a-new-lint-rule-fires-before-trusting-it.md).

---
title: "A reusable check workflow needs its own concurrency group and no push trigger"
date: 2026-08-08
last_updated: 2026-11-01
category: conventions
module: ci
problem_type: convention
component: tooling
symptoms:
  - "a workflow called with workflow_call cancels the run that called it"
  - "the same checks run twice on one push"
  - "a required status check goes missing after its job becomes a uses: call"
root_cause: config_error
resolution_type: config_change
severity: medium
related_components:
  - github-actions
tags:
  - github-actions
  - reusable-workflow
  - workflow-call
  - concurrency
  - ci
---

# A reusable check workflow needs its own concurrency group and no push trigger

## Setup

mitten has one copy of its checks. `.github/workflows/ci.yml` runs format, lint, typecheck, test
and build, and has two entry points: `pull_request`, and `workflow_call` from `release.yml`, whose
`check` job is just `uses: ./.github/workflows/ci.yml` and whose `image` job `needs: check`. So a
pull request and a `v*.*.*` tag pass the same gate. A workflow that is both an entry point and a
callee has three sharp edges.

## 1. The callee can join the caller's group and cancel it

Inside a called workflow, `github.workflow` can evaluate to the caller's name. The usual group,
`${{ github.workflow }}-${{ github.ref }}` with `cancel-in-progress: true`, then yields the same
string the caller already holds, and the child cancels its parent.

Give each workflow a literal prefix no other can produce:

```yaml
# ci.yml
concurrency:
  group: ci-${{ github.workflow }}-${{ github.event.pull_request.number || github.ref }}
  cancel-in-progress: true

# release.yml
concurrency:
  group: release-${{ github.ref }}
  cancel-in-progress: false
```

The prefix holds however `github.workflow` resolves, so it stays correct even if the rule above
is remembered wrong. Do not tidy it away.

## 2. A push trigger on the callee runs the gate twice

Pick triggers by asking how the workflow is entered. Pull requests enter `ci.yml` directly; a
release enters through `release.yml`'s call. Adding `push` to `ci.yml`, as a single-workflow repo
would, makes a tag push run the checks once on its own and once inside the release.

## 3. The status check gets a new name

A `uses:` job reports as `<caller job> / <callee job name>`: here
`check / Format, lint, typecheck, test, build`. A branch rule that names the old check stops
matching, and a missing required check does not show red. Rename neither half without updating
the rule. A `uses:` job also cannot set `runs-on`, `timeout-minutes` or `steps`; those live in
the callee, and the call site keeps only `permissions`, `needs`, `if`, `with` and `secrets`.

## Checking a change

YAML that parses proves only syntax. Open a pull request and confirm the CI run appears
(`gh run list --branch <branch>`); for the release path, push a tag and confirm one `check` run
inside the Release run and no separate CI run.

Step order inside `ci.yml` matters too: `db:generate` and the `packages/*` build come before
typecheck and tests, see
[fresh worktree needs install and db:generate](../developer-experience/fresh-worktree-needs-install-and-db-generate-before-checks.md).

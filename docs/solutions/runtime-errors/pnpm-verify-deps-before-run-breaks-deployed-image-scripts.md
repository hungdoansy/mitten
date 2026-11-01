---
title: "pnpm 11 reinstalls before running a script, breaking db:migrate in the deployed image"
date: 2026-08-15
category: runtime-errors
module: deployment
problem_type: runtime_error
component: tooling
severity: high
symptoms:
  - "`pnpm run db:migrate` in the container exits 243 with 'Command failed with exit code 243: pnpm install --production'"
  - "The underlying error is [EACCES] permission denied opening a _tmp_ file in the app directory"
  - "The migration step (an init container, or the compose `migration` service) fails on every start"
root_cause: config_error
resolution_type: config_fix
tags:
  - pnpm
  - pnpm-11
  - docker
  - workspace
  - prisma-migrate
  - init-container
  - verify-deps-before-run
related_components:
  - prisma
  - deployment
---

# pnpm 11 reinstalls before running a script, breaking db:migrate in the deployed image

## Problem

After the monorepo conversion, `pnpm run db:migrate` inside the built bot image fails
immediately:

```
pnpm: Command failed with exit code 243: pnpm install --production
    at runDepsStatusCheck (…/pnpm.mjs:214345:7)
```

Running the install directly shows the real error:

```
[EACCES] EACCES: permission denied, open '/app/_tmp_7_06984957adfe095c21350599977d9381'
```

This is the one command the deployment cannot lose. The migration step runs literally
`command: ["pnpm", "run", "db:migrate"]` from the image's `WORKDIR` — the compose
`migration` service in `docker-compose.yml` does, and so does an init container or one-shot
job in any other orchestrator — so a failure here blocks every start of the app. When that
deploy config lives outside this repo, nothing in this repo reports it.

## Root cause

Two independent faults, both introduced by the switch to `pnpm deploy`.

**pnpm 11 verifies dependencies before running any script.** `verifyDepsBeforeRun`
defaults on: pnpm compares `node_modules` against the lockfile and, if it decides the
tree is stale, runs `pnpm install --production` to reconcile it before the script.
`pnpm deploy` leaves a generated `pnpm-lock.yaml` and `pnpm-workspace.yaml` in the
deployed directory, whose importer entries point at build-time paths
(`@mitten/db@file:///repo/packages/db`), so the check always decides an install
is needed. Even with permissions fixed this is wrong in a production image: the tree is
already final, and a migration step should never need registry access to run a
migration.

**`WORKDIR` creates the directory as root.** `COPY --chown=nodejs:nodejs` sets ownership
of what it copies, not of the directory it copies into, so `/app` itself stayed
root-owned while its contents were correct. Anything writing a sibling temp file as the
runtime user then fails with `EACCES`.

## Resolution

In the production stage only — not repo-wide, since the check is useful in development
where a stale `node_modules` is a real hazard:

```dockerfile
ENV pnpm_config_verify_deps_before_run=false

WORKDIR /app
RUN chown nodejs:nodejs /app
COPY --from=builder --chown=nodejs:nodejs /prod/bot ./
```

Note the env var spelling: pnpm 11 reads `pnpm_config_*`, having dropped the
`npm_config_*` prefix that earlier versions honored.

## Gotcha worth remembering

**A Dockerfile that builds proves nothing about the commands the deployment runs.** This
image built clean, started, served traffic, and shut down gracefully. The only thing that
surfaced the fault was executing the deployment's exact command string inside the image.

Read the deploy contract rather than assuming it — the compose file here, or the manifests
or values file of whatever runs the image, even when they live in another repository — and
then run *that literal command*, not an approximation of it. `prisma migrate deploy` invoked
directly would have passed here and shipped the bug.

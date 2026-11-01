---
title: "When bumping @slack/bolt, move the direct @slack/web-api pin to the version bolt resolves"
date: 2026-07-28
last_updated: 2026-11-01
category: conventions
module: dependencies
problem_type: convention
component: tooling
symptoms:
  - "after a bolt upgrade, tsc reports a WebClient from one @slack/web-api version not assignable to another"
  - "pnpm-lock.yaml holds two @slack/web-api versions"
  - "pnpm warns that bolt wants @types/express 5"
root_cause: duplicate_dependency
resolution_type: dependency_upgrade
severity: medium
related_components:
  - slack
  - pnpm
tags:
  - slack
  - "@slack/bolt"
  - "@slack/web-api"
  - dependency-upgrade
  - pnpm
---

# When bumping `@slack/bolt`, move the direct `@slack/web-api` pin with it

## Why the two are coupled

`apps/bot` depends on `@slack/web-api` directly and gets it again through `@slack/bolt`. Both
copies meet in the code:

- `SlackSender` (`apps/bot/src/services/slack/sender.ts`), the one path for every Slack write,
  builds its own `WebClient` from the direct dependency.
- Bolt hands each listener a client built from bolt's copy, and mitten passes it into functions
  typed with `WebClient` from the direct dependency: `dispatch` in `services/slack/commands.ts`,
  the handlers in `services/slack/handlers/`, the client field in `services/slack/index.ts`.

If the two specifiers resolve to different versions, pnpm installs both, and TypeScript treats
the two `WebClient` classes as unrelated (private members make them nominal). At runtime they are
interchangeable; `tsc` rejects every hand-off. A bolt bump from 4.4.0 to 4.7.3 with only the bolt
line changed produced about ten `TS2345 ... WebClient is not assignable` errors, because bolt
now wanted `@slack/web-api` 7.19.0 while the direct pin held 7.10.0.

## How to bump

1. Change `@slack/bolt` in `apps/bot/package.json` and run `pnpm install`.
2. Read which `@slack/web-api` bolt resolved: in `pnpm-lock.yaml`, the
   `'@slack/bolt@<version>(...)'` entry under `snapshots:` lists it under `dependencies`.
3. Set the direct `@slack/web-api` to that exact version (pins here are exact), install again.
4. Confirm one copy: `grep -c "'@slack/web-api@" pnpm-lock.yaml` should count only that version
   (one entry under `packages:`, one under `snapshots:`).
5. Build `packages/*` and typecheck, so a missing `@mitten/db` build is not mistaken for the
   dependency error.

Today both sit at bolt 4.7.3 and web-api 7.19.0. The same reasoning applies to any package pulled
in both directly and through a sibling when one of its classes crosses between them; for
`@prisma/client` the workspace `catalog:` in `pnpm-workspace.yaml` does the aligning.

## Leave the `@types/express` warning alone

Bolt 4.7.3 declares a peer on `@types/express` 5. mitten runs express 4.22.3 (bolt brings its own
express 5), so its types stay at `@types/express` 4.17.21. Types for express 5 against an express
4 server would be the real mismatch; the peer warning is noise and `tsc` stays clean.

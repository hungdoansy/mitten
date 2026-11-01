---
title: "Removing a config layer: sweep scripts, docs, rule files and runtime strings — not just src/"
category: docs/solutions/conventions
date: 2026-08-14
module: config
component: configuration
problem_type: convention
applies_when:
  - "Removing or renaming an env var, a config tier, or any other config surface the repo advertised"
  - "Removing a feature whose env vars, endpoints or commands are named outside src/"
  - "Working a ticket from an automated scan that points at a single file:line"
  - "Checking that a removed pattern is gone from everywhere it could be learned again"
root_cause: inadequate_documentation
resolution_type: documentation_update
severity: medium
related_components: [configuration, documentation]
tags: [config, env-vars, conventions, documentation, agent-rules, scripts]
---

# Removing a config layer: sweep every surface, not just `src/`

## Why "the code no longer reads it" is not done

App code reads `config.*`, never `process.env`, so deleting an env var or a whole tier of settings
from the bot is a change to `apps/bot/src/config/` (`env.ts`, `providers.ts`, `index.ts`), and the
console's equivalent is `apps/console/src/lib/config.ts`. Typecheck, tests and lint all pass right
after. None of them looks at the places where the old name still lives. We learned this removing an
env-override tier for committed deploy values; it holds just as well for removing a feature.

## Where the name survives

Ordered from the least lasting harm to the most:

| Surface | Examples | Why the gates miss it |
| --- | --- | --- |
| Scripts and build files | `apps/bot/scripts/test-slack.ts`, `.github/workflows/`, `apps/bot/Dockerfile`, `docker-compose*.yml` | `test-slack.ts` reads `process.env` on purpose: importing `@/config` would validate every secret and fail a script that needs two. It sits outside the app's tsconfig (`tsconfig.scripts.json` covers it). It breaks only when someone runs it mid-incident. |
| Operator docs | `README.md`, `docs/`, `.env.example` | Nothing checks prose. |
| Strings in the binary | boot errors, HTTP error bodies, command replies | Rarely asserted by a test. |
| Vocabulary | `docs/concepts.md` | Everyone who onboards learns the stale word. |
| Agent rules and checklists | `CLAUDE.md`, `.claude/rules/` | Worst of all: a step like "add a `FEATURE_*` env var for each feature" rebuilds the deleted layer every time someone follows it. |

Runtime strings can be made immune. The provider boot errors in `apps/bot/src/config/providers.ts`
("No provider is enabled; set …", "… is partly configured; missing …") are built from the same
`GITHUB_VARS` / `GITLAB_VARS` arrays the check reads, and Zod names the failing key for everything
in `env.ts`. A message assembled from the list it checks cannot name a variable that list dropped.

## A scan's file:line is a sample

A ticket filed by a repo scan points at one location. By the time someone picks it up, that file
may have been rewritten and look clean while the same defect lives in a dozen others. A clean
anchor means the problem moved, not that it is fixed. Also resist the shortcut of a note saying
"read old name X as Y": it leaves every stale X in place.

## Checks to run

For each removed name, grep the whole repo, not `src/`:

```bash
rg -n 'REMOVED_VAR_NAME'
```

To catch drift you did not know about, compare the names the config schemas declare with the
backticked names the docs mention:

```bash
# Names the bot and console read: schema keys, quoted names in the provider arrays, env.X reads.
rg -o --no-filename '^\s+([A-Z][A-Z0-9_]+):|"([A-Z][A-Z0-9]*_[A-Z0-9_]+)"|env\.([A-Z][A-Z0-9_]+)' \
   -r '$1$2$3' apps/bot/src/config/env.ts apps/bot/src/config/providers.ts \
   apps/console/src/lib/config.ts | sort -u > /tmp/env-read.txt

# Backticked SCREAMING_SNAKE names in the docs that neither schema declares.
rg -o --no-heading -n '`([A-Z][A-Z0-9]*(_[A-Z0-9]+){1,})`' -r '$1' --glob '*.md' \
   --glob '!docs/solutions/**' . \
 | awk -F: '{print $1"\t"$3}' | grep -vwFf /tmp/env-read.txt | sort -u
```

What is left is either a real finding or something deliberate: placeholders like `YOUR_HOST`,
compose-only variables, or a doc that names a variable to say it no longer does anything. If the
config grows a new way of reading a name, widen the first pattern to match it, or every doc that
correctly names that variable shows up as a false hit.

## Related

- [Config lives in code; env carries only secrets and runtime vars](config-lives-in-code-env-carries-only-secrets.md):
  what belongs in env today, and why the override tiers went away.
- [A repo-wide rename has three reference classes, not one](../workflow-issues/a-repo-wide-rename-has-three-reference-classes-not-one.md):
  the same sweep for a renamed module or file.

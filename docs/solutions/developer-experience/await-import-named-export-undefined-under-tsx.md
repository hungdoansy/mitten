---
title: "`await import()` of a named export is undefined under tsx (pnpm dev) but works in the compiled build"
date: 2026-08-10
problem_type: developer_experience
track: bug
category: developer-experience
module: apps/bot/src/services
component: module-loading
tags:
  - dynamic-import
  - tsx
  - commonjs
  - esbuild
  - dev-vs-prod
  - lazy-import
  - circular-dependency
symptoms:
  - "TypeError: <exportName> is not a function, thrown from a handler that reads fine"
  - "The stack points at a single collapsed line because esbuild transpiled the file"
  - "Only reproduces under `pnpm dev`; the same code path works in the built image"
  - "Destructuring a deferred import yields undefined for every named export"
---

# `await import()` of a named export is undefined under tsx, fine when compiled

## Problem

A deferred import that destructures named exports —

```ts
const { slackService } = await import("@/services/slack")
```

— throws `TypeError: Cannot read properties of undefined` (or `… is not a function`) on first use
under `pnpm dev`, and works in the built image. Reading the code tells you nothing: the module
exports exactly that name.

It never shows up in Jest, which runs through ts-jest, nor in `tsc --noEmit`, which type-checks the
import as valid because it *is* valid. It surfaces only by exercising the code path against a local
dev server.

## Root cause

The two runtimes disagree about what a dynamic `import()` of a CommonJS-transpiled module returns.
`pnpm dev` runs `tsx watch src/index.ts` (`apps/bot/package.json`); the image runs `tsc` output.

Probed under tsx from `apps/bot`:

```
$ pnpm exec tsx -e 'import("@/constants").then(m => console.log(Object.keys(m)))'
[ 'default', 'module.exports' ]
```

tsx/esbuild wraps the CJS module in an ESM-namespace shim exposing only `default` (the whole exports
object) and `module.exports`. Named exports are **not** hoisted, so destructuring silently produces
`undefined` — no error at import time, only at use time. A `require("@/constants")` in the same
process returns every named export.

`tsc` with `module: "commonjs"` (`apps/bot/tsconfig.json`) emits the interop that does hoist them:

```js
await Promise.resolve().then(() => __importStar(require("./services/slack")))
```

`__importStar` copies own enumerable properties onto the namespace, so the compiled build resolves
the names. Hence dev-only breakage.

## Resolution

Prefer a **static** import. Defer only when there is a genuine load cycle — and then defer with
`require()`, not `await import()`.

Static imports are safe even inside a cycle here: `module: "commonjs"` compiles a named import to a
property access at *use* time, so a cycle only bites if a binding is touched during module
initialization.

Where the code does defer, it uses the `require()` form from `.claude/rules/service-patterns.md`,
which behaves the same under both runtimes:

```ts
import type * as SlackModule from "@/services/slack"

// Lazy: the Slack service loads the handler modules, which import this module back.
const { slackService } = require("@/services/slack") as typeof SlackModule
```

That is how `apps/bot/src/services/linking.ts` (`slackTeamOf`), `apps/bot/src/services/mentions.ts`
(`slackSenderOf`) and `apps/bot/src/http/routes/oauth.ts` (`handleOAuthCallback`) reach
`slackService`: the Slack service loads the handler modules, and those reach back into services
that would otherwise import it. The type-only import keeps the return value typed without creating
a runtime edge.

## The gotcha

**"There is no cycle" is the wrong test for whether you may import statically, and `await import()`
is not the safer default.** Two traps:

- A module can be in a cycle and still be safe to import statically (see above), so reaching for
  `await import()` "to be careful" trades a non-problem for a real dev/prod divergence.
- When a cycle really does touch a binding during initialization, `await import()` still is not the
  fix — it carries this bug. Use `require()`, read members off `mod.default ?? mod`, or move the
  shared piece into a module both sides import.

To tell the two runtimes apart when debugging, print `Object.keys()` of the namespace rather than
trusting the destructure — `[ 'default', 'module.exports' ]` is the signature of the tsx shim.

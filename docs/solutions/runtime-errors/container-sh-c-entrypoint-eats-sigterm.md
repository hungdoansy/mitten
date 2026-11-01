---
title: "A shell in front of node as container PID 1 swallows SIGTERM, so graceful shutdown never runs"
date: 2026-07-25
last_updated: 2026-11-01
category: runtime-errors
module: shutdown
problem_type: runtime_error
component: tooling
symptoms:
  - "docker stop prints no 'Shutdown requested' log line"
  - "the container waits out the whole stop grace period, then dies by SIGKILL"
  - "Bull jobs running at redeploy are abandoned; Redis and Postgres connections are cut mid-use"
root_cause: config_error
resolution_type: code_fix
severity: high
related_components:
  - docker
  - queue
  - redis
  - prisma
tags:
  - sigterm
  - graceful-shutdown
  - docker
  - pid-1
  - keep-alive
---

# A shell in front of node as container PID 1 swallows SIGTERM

## What happened

The bot image once started with `CMD ["sh", "-c", "NODE_ENV=production node dist/index.js"]`.
That makes `sh` PID 1 and `node` its child. Alpine's busybox `sh`, run this way without `exec`,
does not pass SIGTERM on, so on `docker stop` or a compose redeploy the shutdown handler never
ran. The container sat idle for the grace period and was then SIGKILLed, dropping in-flight Bull
jobs and open connections on every deploy. The handler was fine; the signal never reached it.

## The rule

The long-running process must be PID 1, or sit behind an init that forwards signals.

- Use exec form with the binary itself: `CMD ["node", "dist/index.js"]`.
- Set env with `ENV`, not inline in a shell command.
- No wrapper that spawns node as a child: not `sh -c` without `exec`, not `pnpm start`, not
  `pnpm --filter @mitten/bot start` (the natural-looking monorepo form).
- If a child process ever needs reaping, add `tini` or `docker run --init`. The bot spawns none.

Both images follow it. `apps/bot/Dockerfile` ends in `ENV NODE_ENV=production` and
`CMD ["node", "dist/index.js"]`; `apps/console/Dockerfile` runs
`CMD ["node", "node_modules/next/dist/bin/next", "start"]`. The compose `migration` service runs
`pnpm run db:migrate`, which is fine: it is one-shot and nothing stops it.

## Shutdown must fit the grace period

Delivering the signal is half the fix. `server.close()` resolves only when every socket has
closed, and an idle keep-alive socket stays open until the client drops it, so an unbounded close
can take longer than the grace period and end in the same SIGKILL.

`drainHttp()` in `apps/bot/src/index.ts` bounds it: it stops accepting connections, closes each
keep-alive socket as its request finishes (a 500 ms `closeIdleConnections()` sweep), and after
`config.app.httpDrainTimeoutMs` (5000 ms) force-closes the rest with `closeAllConnections()`.
That leaves time for the rest of the teardown, which runs in dependency order because a request
still finishing may need the queues, Redis or Postgres:

```typescript
const teardown = [
  ["http", drainHttp],
  ["queues", () => queueService.close()],
  ["redis", () => redisService.disconnect()],
  ["postgres", () => prismaService.disconnect()],
] as const
```

`shutdown()` runs each step on SIGTERM or SIGINT, logs `Released on shutdown` per resource, and
exits 0, or 1 if a step throws. Later work is scheduled through Bull, not timers, so nothing
in-process needs disarming first.

## Checking it

`docker stop <container>` should print `Shutdown requested`, one `Released on shutdown` line per
resource and `Shutdown finished`, then exit 0 well inside the grace period (10 s by default). In
the container, `ps` should show PID 1 as `node dist/index.js`. When last checked after the
workspace move, stop took about a quarter of a second.

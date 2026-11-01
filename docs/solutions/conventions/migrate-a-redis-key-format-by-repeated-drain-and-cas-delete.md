---
title: "Migrate a Redis key to a new format by repeated drain and compare-and-delete"
module: "redis"
date: "2026-08-07"
problem_type: convention
component: background_job
severity: medium
applies_when: "Changing the format or type of a durable Redis key (JSON array to set, v1 to v2, renamed key) while old and new code can share the same Redis — more than one replica, or a rolling update where the new process starts before the old one stops"
tags:
  - "redis"
  - "migration"
  - "rolling-deploy"
  - "getstrict"
  - "compare-and-delete"
related_components:
  - "redis"
---

# Migrate a Redis key to a new format by repeated drain and compare-and-delete

## Context

Changing a Redis key's format means the data already under the old key has to move, and the
obvious migration — read the old key, copy, delete it, and remember you did it — is wrong in three
separate ways whenever two code versions can run against the same Redis at once. That is the case
with more than one replica, and during any rolling update that starts the new process before
stopping the old: for the length of the overlap, old code keeps writing the old key while new code
reads the new one.

All three mistakes have the same shape: treating a Redis result that means *"I don't know"* as if
it meant *"there is nothing here"*, and then deleting data on the strength of it. The rule was
first worked out moving a shared JSON-array index to a native Redis set; the primitives it relies
on are all in `apps/bot/src/services/redis.ts`.

## Guidance

Write the migration so it can never delete data it did not copy. Four rules:

**1. Drain on every operation — do not memoize.** The natural instinct is to run the migration once
per process and cache the result. During an overlapping deploy that is exactly wrong: an old
process writes new data into the legacy key *after* a new process's first look, and a memoized
"already migrated" flag guarantees nobody ever reads it again. Re-running the drain on every access
is what makes those late writes recoverable. The steady-state cost is one GET on a missing key.

**2. Read strictly.** `redisService.get` and `getJSON` swallow a Redis failure into `null`, which is
indistinguishable from an absent key. Under a blind delete that turns a two-second Redis blip into
"the legacy key was empty, delete it." Use `getStrict`, so an outage throws, is caught, and is
retried on the next call — see [an absent pointer is unknown, not a negative](absent-state-pointer-is-unknown-not-a-negative.md).

**3. Gate the delete on the copy actually succeeding.** The write wrappers return `false` on
failure rather than throwing — `set`, `setnx`, `saddWithTtl`. An ignored return value plus an
unconditional delete destroys the only copy of the data.

**4. Delete with a compare-and-delete, not `del`.** Even with 1–3 right, an old process can rewrite
the legacy key between this process's read and its delete. `delIfEqual(key, raw)` deletes only if
the value is still the one that was copied; a rewritten value fails the compare and survives for
the next drain. (`delIfEqual` already exists for the delivery lock: `releaseDeliveryLock` in
`apps/bot/src/services/cache.ts` uses it so a stalled worker cannot clear a replacement lock.)

Point the new format at a **versioned or renamed key** rather than reusing the name. Reusing it
means the first `SMEMBERS` against a leftover string value fails with `WRONGTYPE`, and it makes the
delete-then-recreate window racy for no benefit.

Delete the drain and the legacy key constant once the overlap is over — say so in the code comment,
or it becomes permanent.

## Which keys this applies to

The rule is for **durable** keys — ones with no TTL whose loss is a user-visible regression.
Sorting today's keys:

| Key | Kind | Migration needed? |
| --- | --- | --- |
| `tracked_prs:{identity}:{version}`, `cache_version:{type}` (`cache.ts`) | Cache rebuilt from Postgres | No — losing it is a cache miss |
| `github_app_token:{owner}` (`providers/github/api.ts`) | Cache, 55-minute TTL | No |
| `oauth_state:{nonce}` (`services/linking.ts`) | Single-use, 10-minute TTL | Read both formats for one TTL instead |
| `delivered:{key}`, `delivery_lock:{key}` (`cache.ts`; keys from `services/outbox/keys.ts`) | Idempotency state, TTL'd | Read both formats for one TTL instead — a missed marker double-posts on a retry |
| `delivery_status:{deliveryId}` (`cache.ts`), `rate_limit:channel:{id}` (`rate-limiter.ts`) | Status and pacing, short TTL | No |
| `webhook_last:{provider}:{outcome}`, `stale_check` (`constants/admin.ts`) | Console status, no TTL | No — the next webhook or check rewrites it |
| `thread_participants:{channelId}:{messageTs}` (`cache.ts`) | Who joined a thread, 180-day TTL renewed by each event | Yes — too long to wait out, and a lost set re-announces everyone who joined |
| `link_nudged:{provider}:{slackUserId}` (`services/slack/link-nudge.ts`) | **Durable, no TTL** | **Yes** |

`link_nudged` is the clearest case for this pattern today. `nudgeUnlinkedPoster` sets it with
`setnx` and no TTL, so a user who ignores the "link your account" suggestion is never asked again.
Renaming it — say, to scope it by host — without moving the old markers re-nudges every user who
already dismissed it. For short-lived keys, checking both the old and the new name until the
longest TTL has passed is simpler than a drain and loses nothing.

## Why This Matters

A migration failure reproduces the bug it is least likely to be blamed for. Data silently
disappears from a key; the code that reads it behaves as if it had never been written; nothing
errors. For an aggregated key (an index of ids) that means entities silently drop out of whatever
iterates it. For a marker it means the bot repeats something it promised to do once.

A migration that loses data on an unlucky read is not a smaller version of the original problem;
it is a new one, introduced through the fix, and it will be blamed on the old code.

## When to Apply

Any change to how an existing durable Redis key is stored, while two code versions can overlap: JSON
array to native set/hash, key rename, `v1` to `v2`, or a schema change inside the value. It applies
to the whole overlap window, not just the moment of deploy.

It does not apply to a key that is rebuilt from an authoritative source (a cache), where losing the
contents is a cache miss rather than data loss.

## Example

The shape, for a legacy JSON array of ids moving to a native set, with all four rules. `RedisService`
no longer has plain `sadd` and `smembers` wrappers (nothing called them); add them back, fail-soft
like the rest, before using this:

```typescript
private async migrateLegacyIndex(): Promise<void> {
  try {
    const raw = await redisService.getStrict(LEGACY_KEY)                    // 2
    if (raw === null) return

    const ids: unknown = JSON.parse(raw)
    if (!Array.isArray(ids)) {
      logger.warn("Legacy index is not an array, leaving it in place", { key: LEGACY_KEY })
      return
    }

    // 3 — a false from the wrapper leaves the legacy key for the next attempt
    if (ids.length > 0 && !(await redisService.sadd(NEW_KEY, ...ids))) return
    await redisService.delIfEqual(LEGACY_KEY, raw)                            // 4
  } catch (error) {
    logger.error("Skipped legacy index migration", { error })
  }
}

// 1 — every accessor drains first, so late writes from old code are picked up
private async getIds(): Promise<string[]> {
  await this.migrateLegacyIndex()
  return redisService.smembers(NEW_KEY)
}
```

Test it with the failures a plain in-memory mock cannot express: a `getStrict` that throws, an
`sadd` that returns `false`, and a hook that rewrites the legacy key from inside `sadd` to stand in
for old code writing mid-migration. Confirm each test fails against its mutation (`delIfEqual` →
`del`, ignoring the `sadd` result, `getStrict` → `get`).

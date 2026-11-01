---
title: "An absent 'latest' pointer is unknown, not proof of a newer state"
module: "redis"
date: "2026-08-04"
last_updated: "2026-08-09"
problem_type: convention
component: background_job
severity: medium
applies_when: "Comparing a stored or fetched value against an expected one to gate an action, where either side can be absent — a Redis key that can be evicted or lost on redeploy, or an identity that may not be resolved yet"
tags:
  - "redis"
  - "getstrict"
  - "null-handling"
  - "slack"
related_components:
  - "redis"
  - "slack"
---

# An absent 'latest' pointer is unknown, not proof of a newer state

## Problem

A gate reads a stored value and compares it with what it expects: "is this message still the
latest one?", "was this send already delivered?", "is this event from the bot itself?". When the
stored side can be **absent**, the obvious comparison quietly gives absence a meaning it does
not have.

The case that produced this rule was a Refresh button on a since-removed report: only the latest
report per channel was refreshable, "latest" was one Redis pointer, and the gate was

```typescript
const latest = await redisService.get(latestKey)
if (latest !== messageTs) { /* reject as outdated */ }
```

It rejected the genuinely latest message whenever the pointer was missing.

## Root cause

`null` does not mean "a newer value exists". It means **unknown**: the key expired, was lost on a
redeploy, or — with the swallowing read — a Redis error was turned into `null`.
`redisService.get` (`apps/bot/src/services/redis.ts`) catches every failure, logs `Redis GET
failed`, and returns `null`, so an outage and a missing key are indistinguishable to the caller.

Tightening TTLs or "making the key more durable" does not fix it. A flush drops the key regardless;
the bug is the **interpretation of `null`**, not its lifetime.

## Solution

Two separate decisions, made explicitly:

1. **Separate outage from absence at the read.** Use `redisService.getStrict`, which throws on a
   Redis failure and returns `null` only for a genuinely absent key, whenever a swallowed `null`
   would flip a decision. `getDelStrict` is the consume-once variant.
2. **Decide what each outcome means at the comparison.** Only a value that is *present and
   different* is a confident negative: gate on `value !== null && value !== expected`, never on
   `value !== expected` alone.

The delivered-marker read in `cacheService.isDelivered` (`apps/bot/src/services/cache.ts`) is
the surviving example of both halves:

```typescript
public async isDelivered(messageKey: string): Promise<boolean> {
  try {
    return (await redisService.getStrict(keyOf.delivered(messageKey))) !== null
  } catch (error) {
    logger.error("Could not read a delivered marker", { error, messageKey })
    return false
  }
}
```

The read is strict, so an outage reaches the catch instead of masquerading as "not delivered".
The catch then makes a *documented* choice — fail open, because a rare duplicate post is safer
than silently dropping one. The answer to "what does unknown mean here" is written down next to
the code, not inherited from whatever `get` happens to return.

`consumeOAuthState` (`apps/bot/src/services/linking.ts`) makes the opposite choice for the same
reason: it reads `oauth_state:{nonce}` with `getDelStrict`, so an outage throws and the OAuth
callback fails closed rather than treating the nonce as merely absent.

## The equality form

The same confusion shows up in an equality **match**, where it produces a false positive instead
of a false negative. `slackService.getBotUserId()` (`apps/bot/src/services/slack/index.ts`)
returns `string | null` — it stays `null` until the startup `auth.test` handshake succeeds. An
event with no `user` compares equal to an unresolved bot id, so `event.user === botUserId` would
skip it as the bot's own.

The reaction handler in `apps/bot/src/services/slack/handlers/pr-tracking.ts` establishes presence
before comparing:

```typescript
const botUserId = slackService.getBotUserId()
if (botUserId && event.user === botUserId) {
  logger.debug("[reaction_added] skip: reactor is mitten bot itself", { user: event.user })
  return
}
```

`parseInvocationText` (`apps/bot/src/services/slack/commands.ts`) does the same before stripping
a leading `<@BOTID>` mention.

Note the harm inverts with the operator. `!==` turns absence into a visible false reject; `===`
turns it into a **silent drop**, with nothing to notice. The quieter direction is the more
dangerous one.

## Prevention

- **An absent value must not participate in a comparison that decides anything.** The guard
  belongs at the comparison, not at the read. This holds for unresolved identities as much as for
  evictable keys.
- **Use `getStrict` for reads whose swallowed `null` would flip a decision.** Reserve swallowing
  `get` for paths where "unknown" and the safe default genuinely coincide, such as a cache miss
  that just triggers a database read.
- **Test the throw path, not only the absent path.** Mock a `getStrict` rejection and assert the
  documented fallback (fail open, fail closed, retry prompt) — the absent-key test alone passes
  against the buggy `get` version too.

---
title: "OAuth account-linking state must be a single-use nonce, not the raw user ID"
date: 2026-07-25
problem_type: security_issue
track: knowledge
category: conventions
module: services/linking
component: oauth
tags:
  - oauth
  - csrf
  - security
  - redis
  - account-linking
applies_when: "An OAuth or other redirect flow whose callback attaches an outside identity to a local user named by a round-tripped parameter"
---

# OAuth account-linking state must be a single-use nonce, not the raw user ID

## The attack

Linking ties a Slack user to their GitHub or GitLab account: the App Home button sends the user to
the host's authorize page, and the callback stores an `AccountLink` for whichever Slack user the
request names. The only thing that names that user on the way back is the `state` query parameter,
and it passes through the browser.

If `state` were the Slack user ID itself, anyone could forge it. Slack IDs are easy to learn and
the OAuth `client_id` sits in every authorize URL. An attacker would start an authorize flow with
`state=<victim's Slack ID>`, approve it with their own GitHub account, and the callback would link
the attacker's identity and token to the victim. From then on, mention lookups would resolve the
victim to the attacker, and the victim's own link would be overwritten.

## The rule

`state` is an opaque, server-minted, single-use nonce. Who it belongs to is stored server-side,
where the browser cannot write. The callback trusts that stored binding and nothing else from the
request.

What that takes, in mitten:

1. **Mint and store.** `startLink` in `apps/bot/src/services/linking.ts` draws 32 random bytes,
   stores `oauth_state:{nonce}` with `{ slackUserId, provider }` for 10 minutes, and passes only
   the nonce to the adapter's authorize URL. If the store fails it throws: a link whose callback
   could never resolve is worse than an error.
2. **Consume in one step.** `consumeOAuthState` reads the key with `redisService.getDelStrict`, a
   single `GETDEL`. With a separate read and delete, two callbacks racing on one nonce could both
   succeed. Unknown, expired, already-used or unparseable nonces return `null`, and
   `apps/bot/src/http/routes/oauth.ts` answers 400.
3. **Bind the nonce to its provider.** One `oauth_state:` namespace serves every provider, so the
   stored value carries `provider` and a nonce minted for GitLab is refused at the GitHub
   callback.
4. **Fail closed.** `getDelStrict` throws on a Redis error instead of returning `null` the way the
   soft `get` does. An outage becomes a 500, never "no nonce, carry on".
5. **Keep the nonce out of logs.** A live nonce works like a password for ten minutes; anyone who
   can read logs could replay it. The link-button handler logs the Slack user and provider, never
   the authorize URL.

```ts
// The whole trust decision: what Redis says the nonce was minted for.
const slackUserId = await consumeOAuthState(state, provider)
if (!slackUserId) {
  res.status(400).json({ error: "Invalid or expired OAuth state" })
  return
}
```

## When it applies

Any redirect flow (OAuth, magic links, invite links) whose callback writes against a principal the
browser sent back. If that value decides who gets written to, it must be a nonce you minted and
resolve yourself, never an identifier the caller could type.

## Tests

`apps/bot/src/services/__tests__/linking.test.ts` covers the nonce and its binding, atomic
single-use consume, the cross-provider refusal, failing closed when the state cannot be stored, and
a Redis outage propagating out of the consume.

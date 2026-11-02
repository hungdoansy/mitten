---
paths:
  - "apps/bot/src/providers/**"
  - "apps/bot/src/config/providers.ts"
---

# Providers

The core talks to git hosts only through `ProviderAdapter` (`apps/bot/src/providers/types.ts`).
GitHub and GitLab each implement it under `providers/github/` and `providers/gitlab/`; the core
reaches them through `providers/registry.ts`.

## The boundary

- **Import fence.** Nothing outside `src/providers/` imports `@octokit/*`, `octokit`,
  `jsonwebtoken`, or anything under `providers/github/` or `providers/gitlab/`. Only
  `providers/types` and `providers/registry` are importable from outside.
  `providers/__tests__/import-fence.test.ts` fails CI on a violation — move the code behind the adapter.
- **Adapters return data, never Slack text.** Rendering lives in `utils/formatters.ts`, which
  branches on the provider only through `refLabel` and `noun`.
- **Identity is `kind | host | repoPath | number`** (`refKey`). `repoPath` is lowercase; compare
  identities, never URLs — two spellings of one PR are one tracking.
- **A provider is on when its whole env group is set** (`resolveProviders` in
  `config/providers.ts`). A partial group fails boot; there is no config file.
- `verifyWebhook` runs in the route and must be constant-time; `parseWebhook` runs in the worker
  and turns anything unhandled into `events: []`. `parseHeaders` lists every header
  `parseWebhook` reads; only those are enqueued, so a secret-bearing header never reaches Redis. `getPr` answers `null` for 404/403 and throws
  only on transport errors.
- **`confirmEvent` (optional)** reads a parsed event back from the host before it posts, for a
  provider whose webhook secret is shared too widely to trust a payload alone (GitLab: one secret,
  sent verbatim, for every project). `processDelivery` calls it only for events on a tracked PR;
  it returns the event with the host's facts, or null to drop it.

## Fixtures come from the provider's docs

Webhook fixtures live in `providers/{kind}/__tests__/fixtures/`, each with a `_source` key naming the docs
page and an `_event` key holding the event header. Copy payloads from the provider's webhook docs;
when the docs have no example for a case, edit a copy of the nearest one and say what changed in
`_source`. Never write a payload from memory — header names and `action` values drift.

## Add a neutral event

1. Add the variant to `PrEvent` in `providers/types.ts`.
2. Map it in each adapter's `webhook.ts`; an adapter with no counterpart simply never emits it.
3. Add a formatter case in `formatEvent` (`utils/formatters.ts`) — `tsc` flags the missing case.
4. Decide its delay and root reaction in `processDelivery` (`services/queue/processors.ts`); its
   Slack layout is the `formatEvent` case from step 3, which the outbox renders at send time.
5. Add a fixture row per adapter to `providers/__tests__/contract.test.ts`.

## Add a provider

1. Add the kind to `ProviderKind`, the `Provider` enum in `packages/db/prisma/schema.prisma`
   (then add a migration with `db:migrate:dev` and run `db:generate`), and `providerColumn` /
   `providerKind` / `providerName` / `parseProvider` in `providers/types.ts`.
2. Add its env group to `resolveProviders`, with tests for the partial-group cases.
3. Write `providers/{kind}/`: `urls.ts`, `webhook.ts`, `api.ts`, `oauth.ts` and `adapter.ts`,
   with fixtures copied from the provider's docs.
4. Register the adapter factory in `providers/registry.ts` and mount
   `POST /webhooks/{kind}` in `http/routes/index.ts`.
5. Add its row to `providers/__tests__/contract.test.ts` and get it green.
6. Teach `findUnconfiguredPrHosts` (`utils/unconfigured-hosts.ts`) its PR URL shape.

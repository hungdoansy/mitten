---
paths:
  - "packages/db/**"
  - "apps/bot/src/database/**"
---

# Database & Prisma Conventions

The schema is `packages/db/prisma/schema.prisma`; the bot is the only code that talks to Postgres.

## Schema

- Models are PascalCase in Prisma and snake_case in Postgres: every model has
  `@@map("table_name")`, and every camelCase field has `@map("column_name")`.
- Enums: PascalCase name, SCREAMING_SNAKE_CASE values, `@@map("enum_name")` to snake_case.
- Every timestamp is `@db.Timestamptz(6)`.
- Every model has `createdAt` (`@default(now())`) and `updatedAt` (`@updatedAt`).

## Access

Queries go through the `prismaClient` singleton; anything that must succeed or fail as one goes
inside its `$transaction`:

```ts
import { prismaClient } from "@/database/prisma"

await prismaClient.$transaction(async (tx) => {
  // several writes, all or nothing
})
```

`prismaService` (same file) is lifecycle only: `connect` and `disconnect` for boot and shutdown,
`healthCheck` for `/health`. Do not add queries to it.

## Migrations

1. Change `schema.prisma`.
2. `pnpm --filter @mitten/bot db:migrate:dev` creates the migration and applies it locally.
3. `pnpm --filter @mitten/db db:generate` rebuilds the client.
4. A deployment runs `pnpm run db:migrate` (`prisma migrate deploy`: applies, never generates).
   In `docker-compose.yml` that is the one-shot `migration` service, which `app` waits on.

Do not hand-edit a migration's SQL once written. The one exception: a migration that failed and is
applied nowhere may be fixed in place (no environment has its checksum, so nothing drifts).

History begins at `20260814000000_init`, produced by `prisma migrate diff --from-empty` from the
datamodel. It holds the whole schema at that point, so a fresh database applies one file, and
regenerating it from `schema.prisma` gives the same SQL byte for byte: keep it unedited.

## Indexes: `CONCURRENTLY` goes alone

Prisma Migrate does not open a transaction for a Postgres migration, but Postgres runs a
multi-statement file sent as one batch inside an implicit one. `CREATE INDEX CONCURRENTLY` refuses
to run in a transaction, so next to any other statement it fails (`P3018`, SQLSTATE `25001`).

- Default to plain `CREATE INDEX`. It is transaction-safe, batches with anything, and on mitten's
  table sizes its write lock lasts milliseconds.
- For a large table under heavy writes, put a single `CREATE INDEX CONCURRENTLY` in a migration of
  its own, as the only statement, without `BEGIN`/`COMMIT`.

Background: [build Prisma indexes concurrently on hot tables](../../docs/solutions/conventions/build-prisma-indexes-concurrently-on-hot-tables.md).

## A failed migration (P3009)

Until the failure is cleared, no migration applies and the `migration` service fails on every
start. To recover:

1. **See what it left behind.** A file Postgres rejected outright (the batched `CONCURRENTLY` case)
   changed nothing. A `CONCURRENTLY` build that died partway leaves an `INVALID` index; drop it
   first or the retry trips over it. Look in `_prisma_migrations.logs` and `\di+`.
2. Correct the SQL in place (it is applied nowhere).
3. `prisma migrate resolve --rolled-back <migration_name>` against the target database.
4. `prisma migrate deploy` with the corrected file.

Resolve only once the corrected file is what will run next; resolving while the old image is still
deployed lets it apply the broken SQL again. The underlying error is in `_prisma_migrations.logs`
or the first run's container log, not in the retries.

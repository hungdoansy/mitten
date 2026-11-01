---
title: "CREATE INDEX CONCURRENTLY must be the only statement in its Prisma migration"
date: 2026-07-25
last_updated: 2026-11-01
category: conventions
module: database
problem_type: convention
component: database
symptoms:
  - "prisma migrate deploy fails with P3018 and Postgres error 25001"
  - "'CREATE INDEX CONCURRENTLY cannot run inside a transaction block'"
  - "every later deploy stops at P3009 because a failed migration is on record"
root_cause: migration_batching
resolution_type: migration
severity: high
related_components:
  - prisma
  - postgresql
tags:
  - prisma
  - postgresql
  - migration
  - index
  - concurrently
  - locking
---

# `CREATE INDEX CONCURRENTLY` must be the only statement in its Prisma migration

## The failure

A migration once hand-edited all of its new indexes to `CREATE INDEX CONCURRENTLY`, several to a
file, to avoid locking writes during the build. Deploy failed:

```
Error: P3018
Database error code: 25001
ERROR: CREATE INDEX CONCURRENTLY cannot run inside a transaction block
```

Prisma was not the cause. Prisma Migrate does not wrap a PostgreSQL migration in a transaction
unless the file says `BEGIN;`. But it sends the whole file as one query string, and Postgres runs
a multi-statement query string as one implicit transaction. `CONCURRENTLY` refuses to run inside
any transaction, so the first such statement failed, the migration was recorded as failed, and
P3009 then blocked every migration after it.

## The rule

- **Default: plain `CREATE INDEX`, as `prisma migrate dev` writes it from `@@index`.** Ship it
  unedited. It takes a `SHARE` lock that blocks writes only while the index builds, which is
  brief on small tables and instant on a fresh database. Every index mitten has today is plain,
  starting with `20260814000000_init`.
- **Only for a table both large and written constantly, use `CONCURRENTLY`, alone.** One
  `CREATE INDEX CONCURRENTLY` per migration directory, no other statement, no `BEGIN;`/`COMMIT;`.
  A one-statement file runs outside any transaction. The candidates here are `message_deliveries`
  (a row per delivered notice) and `pr_trackings` (read on every webhook), once they are big.

The trade-off: a `CONCURRENTLY` build that dies halfway leaves an `INVALID` index, which must be
dropped before a retry. Plain `CREATE INDEX` cannot fail that way.

## Column order in a composite index

Equality columns first, the range column last. `message_deliveries` is read by tracking, newest
first, so its index is `@@index([trackingId, createdAt])`, not the reverse. The wrong order gives
no error; the planner just skips the index and scans.

## Recovering a blocked deploy

1. See what the failed migration left. A multi-statement file rejected up front ran nothing. A
   lone `CONCURRENTLY` that started and failed leaves an invalid index:

   ```sql
   SELECT c.relname FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
   WHERE NOT i.indisvalid;
   -- then DROP INDEX CONCURRENTLY IF EXISTS "public"."<name>";
   ```

2. Fix the SQL: drop `CONCURRENTLY`, or split it into one-statement migrations. Editing a migration
   that failed and is applied nowhere is safe.
3. `prisma migrate resolve --rolled-back <migration_name>` against that database.
4. Deploy the image with the fixed file; the compose `migration` service runs
   `pnpm run db:migrate` (`prisma migrate deploy`).

Resolve only once the fixed file is ready to ship, or the old image re-applies the broken SQL
and fails again. The real error is in `_prisma_migrations.logs`, or in the migration container's
first run, not in the retries after it.

The migration workflow itself is in [the database rules](../../../.claude/rules/database-prisma.md).

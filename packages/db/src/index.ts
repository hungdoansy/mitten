/**
 * The bot's single entry point to Postgres. The console never imports this package: it reads
 * and acts through the bot's `/admin` API (`@mitten/wire`).
 *
 * Declares top-level `main` and `types` rather than an `exports` map: `apps/bot` sets
 * `module: commonjs` with no `moduleResolution`, which is node10, and node10 ignores
 * `exports` entirely — a package that only advertises itself there is invisible to it.
 *
 * The generated client is re-exported from this package's own `generated/` directory,
 * not from `@prisma/client`, so every consumer resolves one physical client. Two copies
 * produce structurally identical but nominally distinct `PrismaClient` types, which is
 * the same "is not assignable" wall two `@slack/web-api` copies once produced here.
 */

// eslint-disable-next-line import/no-relative-parent-imports -- the Prisma generator writes outside src/, and this package has no path alias to reach it
export * from "../generated/client"

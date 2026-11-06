/**
 * The contract between the bot's `/admin` API and the console, its only client. No runtime
 * dependencies and no Prisma: the console must be able to import it without reaching the database.
 */

export * from "./contract"
export * from "./filters"
export * from "./paging"
export * from "./providers"
export * from "./search"

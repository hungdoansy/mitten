import type { Prisma } from "@mitten/db"
import { PrismaClient } from "@mitten/db"

import { config } from "@/config"
import { logger } from "@/utils/logger"

/**
 * Every level uses `emit: "event"`. The string form makes Prisma print to stdout on its own, so
 * those lines skip winston: no service tags, no JSON shape, no respect for LOG_LEVEL.
 *
 * SQL logging follows LOG_LEVEL alone. NODE_ENV belongs to the deployment, and one that ran as
 * "development" would otherwise ship every statement. Leaving the `query` level out (instead of
 * muting it in the listener) also spares the engine from building an event per statement.
 */
export function buildPrismaLogConfig(logLevel: string): Prisma.LogDefinition[] {
  const wantsQueries = logLevel.trim().toLowerCase() === "debug"
  const levels: Prisma.LogLevel[] = wantsQueries ? ["error", "warn", "query"] : ["error", "warn"]
  return levels.map((level) => ({ level, emit: "event" }))
}

/** `params` is left behind on purpose: it holds the bound values, emails and other personal data. */
export function formatPrismaQueryLog(event: Prisma.QueryEvent): { query: string; durationMs: number; target: string } {
  const { query, duration, target } = event
  return { query, durationMs: duration, target }
}

function createClient(): PrismaClient {
  // `$on` only knows the event names while the client still carries the type inferred from `log`,
  // so listeners attach here, before the value is widened to `PrismaClient`.
  const client = new PrismaClient({ log: buildPrismaLogConfig(config.app.logLevel) })

  // A Prisma LogEvent is not an Error, so `error` (kept for real Errors) and `message` (winston's)
  // are both off limits as keys.
  client.$on("error", (event) => {
    logger.error("Prisma reported an error", { prismaMessage: event.message, prismaTarget: event.target })
  })
  client.$on("warn", (event) => {
    logger.warn("Prisma reported a warning", { prismaMessage: event.message, prismaTarget: event.target })
  })
  client.$on("query", (event) => {
    logger.debug("Prisma query", { ...formatPrismaQueryLog(event) })
  })

  return client
}

export const prismaClient = createClient()

export const prismaService = {
  async connect(): Promise<void> {
    try {
      await prismaClient.$connect()
    } catch (error) {
      logger.error("Could not open the Postgres connection", { error })
      throw error
    }
    logger.info("Postgres connection open")
  },

  async disconnect(): Promise<void> {
    try {
      await prismaClient.$disconnect()
    } catch (error) {
      logger.error("Could not close the Postgres connection", { error })
      throw error
    }
    logger.info("Postgres connection closed")
  },

  async healthCheck(): Promise<boolean> {
    return prismaClient.$queryRaw`SELECT 1`.then(
      () => true,
      (error: unknown) => {
        logger.error("Postgres did not answer the health probe", { error })
        return false
      }
    )
  },
}

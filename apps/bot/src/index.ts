#!/usr/bin/env node
import type { Server } from "node:http"
import express from "express"
import { config } from "@/config"
import { prismaService } from "@/database/prisma"
import { registerRoutes } from "@/http/routes"
import { syncChannels } from "@/services/channels"
import { queueService } from "@/services/queue"
import { redisService } from "@/services/redis"
import { slackService } from "@/services/slack"
import { logger } from "@/utils/logger"

/** Set once `listen` runs; shutdown drains it before touching anything it depends on. */
let server: Server | undefined

/** A body-parser rejection (400 malformed, 413 too large) carries its own client status. */
function clientErrorStatus(error: unknown): number | undefined {
  const status = (error as { status?: unknown } | null)?.status
  return typeof status === "number" && status >= 400 && status < 500 ? status : undefined
}

const handleError: express.ErrorRequestHandler = (error, _req, res, _next) => {
  logger.error("Request failed in an HTTP handler", { error })
  // Answering a bad body with 5xx makes the provider retry a delivery that can never succeed,
  // and GitLab switches a hook off after enough of them.
  const status = clientErrorStatus(error)
  if (status === undefined) {
    res.status(500).json({ error: "Internal server error" })
  } else {
    res.status(status).json({ error: error.message })
  }
}

function buildApp(): express.Express {
  const app = express()

  // Mounted ahead of the parsers: Bolt needs the untouched body to check Slack's signature.
  registerRoutes(app)

  app.use((req, _res, next) => {
    logger.debug("HTTP request", { method: req.method, path: req.path, userAgent: req.headers["user-agent"] })
    next()
  })
  app.use(express.json(), express.urlencoded({ extended: true }))

  app.use((_req, res) => {
    res.status(404).json({ error: "Not found" })
  })
  app.use(handleError)

  return app
}

function drainHttp(): Promise<void> {
  const http = server
  if (http === undefined) return Promise.resolve()

  const drainMs = config.app.httpDrainTimeoutMs
  return new Promise((resolve) => {
    // close() settles only when the last socket goes, and an idle keep-alive socket never goes on
    // its own. Reap sockets as their requests end and cut the stragglers at the deadline, so the
    // teardown after this still fits inside the container's stop grace period.
    const reaper = setInterval(() => http.closeIdleConnections(), 500)
    const deadline = setTimeout(() => {
      logger.warn("HTTP drain deadline reached, dropping open connections", { timeoutMs: drainMs })
      http.closeAllConnections()
    }, drainMs)

    http.close((error) => {
      clearInterval(reaper)
      clearTimeout(deadline)
      if (error) logger.error("HTTP server did not close cleanly", { error })
      else logger.info("HTTP server stopped accepting connections")
      resolve()
    })
    http.closeIdleConnections()
  })
}

/** Run in order: in-flight requests may still need the queues, Redis or Postgres. */
const teardown: ReadonlyArray<readonly [resource: string, close: () => Promise<unknown>]> = [
  ["http", drainHttp],
  ["queues", () => queueService.close()],
  ["redis", () => redisService.disconnect()],
  ["postgres", () => prismaService.disconnect()],
]

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  logger.info("Shutdown requested", { signal })
  try {
    for (const [resource, close] of teardown) {
      await close()
      logger.info("Released on shutdown", { resource })
    }
  } catch (error) {
    logger.error("Shutdown failed partway", { error })
    process.exit(1)
  }
  logger.info("Shutdown finished")
  process.exit(0)
}

function installProcessHandlers(): void {
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.on(signal, () => void shutdown(signal))
  }

  const die = (label: string) => (error: unknown) => {
    logger.error(label, { error })
    process.exit(1)
  }
  process.on("uncaughtException", die("Uncaught exception"))
  process.on("unhandledRejection", die("Unhandled promise rejection"))
}

async function expectHealthy(dependency: string, probe: () => Promise<boolean>): Promise<void> {
  if (!(await probe())) throw new Error(`${dependency} health check failed`)
  logger.info("Dependency reachable", { dependency })
}

async function start(app: express.Express): Promise<void> {
  const { nodeEnv, appEnv, port } = config.app
  logger.info("Booting", { nodeEnv, appEnv, port })

  await prismaService.connect()
  await expectHealthy("Database", () => prismaService.healthCheck())
  await expectHealthy("Redis", () => redisService.ping())

  await queueService.addCleanupJob()
  // Channel queues can still hold jobs from the last process. Give them a worker now, not when
  // that channel's next webhook happens to arrive.
  await queueService.registerKnownChannelProcessors()
  await slackService.initialize()

  server = app.listen(port, () => {
    logger.info("HTTP server listening", { port })
  })

  // Records the channels mitten was in before channels were recorded, as on. Not awaited: a
  // channel with no row already counts as on, so nothing waits for this.
  syncChannels(slackService.getClient()).catch((error: unknown) => {
    logger.error("Could not sync the channels mitten is in", { error })
  })
}

const app = buildApp()
installProcessHandlers()
start(app).catch((error: unknown) => {
  logger.error("Startup failed", { error })
  process.exit(1)
})

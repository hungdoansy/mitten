import type { Request, Response } from "express"
import { config } from "@/config"
import { prismaService } from "@/database/prisma"
import { queueService } from "@/services/queue"
import { redisService } from "@/services/redis"
import { logger } from "@/utils/logger"

const label = (up: boolean) => (up ? "healthy" : "unhealthy")

/** Connection URLs carry credentials in their userinfo; mask everything up to the `@`. */
const redactUrl = (url: string) => url.replace(/\/\/.*@/, "//*****@")

function send(res: Response, httpStatus: number, up: boolean, details: Record<string, unknown>): void {
  res.status(httpStatus).json({ status: label(up), timestamp: new Date().toISOString(), ...details })
}

/** 200 when up, 503 when not, so an orchestrator's probe reads the status code alone. */
const sendProbe = (res: Response, up: boolean, details: Record<string, unknown>) =>
  send(res, up ? 200 : 503, up, details)

export async function handleHealthCheck(_req: Request, res: Response): Promise<void> {
  const database = await prismaService.healthCheck()
  const redis = await redisService.ping()
  sendProbe(res, database && redis, { services: { database: label(database), redis: label(redis) } })
}

export async function handleDatabaseHealthCheck(_req: Request, res: Response): Promise<void> {
  const connected = await prismaService.healthCheck()
  sendProbe(res, connected, { database: { connected, url: redactUrl(config.database.url) } })
}

export async function handleRedisHealthCheck(_req: Request, res: Response): Promise<void> {
  const connected = await redisService.ping()
  sendProbe(res, connected, { redis: { connected, url: redactUrl(config.redis.url) } })
}

export async function handleQueueStats(_req: Request, res: Response): Promise<void> {
  let queues: unknown
  try {
    queues = await queueService.getQueueStats()
  } catch (error) {
    logger.error("Could not read queue stats", { error })
    send(res, 500, false, { error: "Failed to get queue stats" })
    return
  }
  send(res, 200, true, { queues })
}

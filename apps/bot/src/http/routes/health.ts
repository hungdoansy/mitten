import type { Request, Response } from "express"
import { prismaService } from "@/database/prisma"
import { redisService } from "@/services/redis"

const label = (up: boolean) => (up ? "healthy" : "unhealthy")

/**
 * `GET /health`: 200 when Postgres and Redis both answer, 503 when not, so an orchestrator's probe
 * reads the status code alone. It is public, so it says only up or down: connection details,
 * queue sizes and channel ids are the console's (`GET /admin/health`), behind its token.
 */
export async function handleHealthCheck(_req: Request, res: Response): Promise<void> {
  const database = await prismaService.healthCheck()
  const redis = await redisService.ping()
  const up = database && redis
  res.status(up ? 200 : 503).json({
    status: label(up),
    timestamp: new Date().toISOString(),
    services: { database: label(database), redis: label(redis) },
  })
}

import { config } from "@/config"
import { redisService } from "@/services/redis"
import { logger } from "@/utils/logger"

const slotKey = (channelId: string) => `rate_limit:channel:${channelId}`

/**
 * Spaces out posts per channel with one short-lived key: whoever creates it posts now, everyone
 * else waits out what is left of it. Both checks fail open, so a Redis outage costs the pacing,
 * never a post.
 */
export class RateLimiterService {
  private static instance: RateLimiterService

  private constructor() {}

  public static getInstance(): RateLimiterService {
    RateLimiterService.instance ??= new RateLimiterService()
    return RateLimiterService.instance
  }

  /** True when this caller took the channel's slot and may post right away. */
  public async checkChannelRateLimit(channelId: string): Promise<boolean> {
    // NX gives the slot to exactly one caller across workers. The spacing is in milliseconds, so
    // PX; Redis rejects PX 0, so never ask for less than 1.
    const spacingMs = Math.max(1, config.rateLimit.channelDelay)
    try {
      const reply = await redisService.getClient().set(slotKey(channelId), "1", "PX", spacingMs, "NX")
      const taken = reply === "OK"
      logger.info(taken ? "Channel slot taken" : "Channel slot busy", { channelId, spacingMs })
      return taken
    } catch (error) {
      logger.error("Channel slot check failed, posting anyway", { error, channelId })
      return true
    }
  }

  /** Milliseconds until the channel's slot frees up, at most `maxWait`; 0 when it is free. */
  public async waitForRateLimit(channelId: string): Promise<number> {
    try {
      // PTTL, because TTL rounds to whole seconds: the tail of a live slot read as 0 and the caller
      // spun until it expired. -2 (no key) and -1 (no expiry) both leave nothing to wait for.
      const remainingMs = await redisService.getClient().pttl(slotKey(channelId))
      const waitMs = remainingMs > 0 ? Math.min(remainingMs, config.rateLimit.maxWait) : 0
      logger.info("Channel slot wait", { channelId, remainingMs, waitMs })
      return waitMs
    } catch (error) {
      logger.error("Channel slot wait check failed", { error, channelId })
      return 0
    }
  }
}

export const rateLimiterService = RateLimiterService.getInstance()

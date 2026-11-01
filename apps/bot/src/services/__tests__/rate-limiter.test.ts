jest.mock("@/services/redis", () => ({
  redisService: { getClient: jest.fn() },
}))

import { config } from "@/config"
import { rateLimiterService } from "@/services/rate-limiter"
import { redisService } from "@/services/redis"

const set = jest.fn()
const pttl = jest.fn()
const getClient = redisService.getClient as jest.Mock

beforeEach(() => {
  set.mockReset()
  pttl.mockReset()
  getClient.mockReset().mockReturnValue({ set, pttl })
})

describe("checkChannelRateLimit", () => {
  it("allows the post when the NX key was acquired", async () => {
    set.mockResolvedValue("OK")
    await expect(rateLimiterService.checkChannelRateLimit("C123")).resolves.toBe(true)
  })

  it("blocks the post when the key already exists", async () => {
    // ioredis returns null — not a throw — when SET ... NX finds the key present.
    set.mockResolvedValue(null)
    await expect(rateLimiterService.checkChannelRateLimit("C123")).resolves.toBe(false)
  })

  it("claims the channel-scoped key with SET NX PX, so two pods cannot both acquire it", async () => {
    set.mockResolvedValue("OK")
    await rateLimiterService.checkChannelRateLimit("C123")

    // A non-atomic GET-then-SET here would let two replicas both see "free" and
    // both post. Assert the flags, not just the key.
    expect(set).toHaveBeenCalledWith("rate_limit:channel:C123", "1", "PX", 1000, "NX")
  })

  it("keeps a sub-second delay exact, and never asks for PX 0", async () => {
    // PX 0 is rejected by Redis, which would make every check throw and
    // silently disable rate limiting through the fail-open branch below.
    const original = config.rateLimit.channelDelay
    set.mockResolvedValue("OK")
    try {
      config.rateLimit.channelDelay = 200
      await rateLimiterService.checkChannelRateLimit("C123")
      expect(set).toHaveBeenLastCalledWith("rate_limit:channel:C123", "1", "PX", 200, "NX")
      config.rateLimit.channelDelay = 0
      await rateLimiterService.checkChannelRateLimit("C123")
      expect(set).toHaveBeenLastCalledWith("rate_limit:channel:C123", "1", "PX", 1, "NX")
    } finally {
      config.rateLimit.channelDelay = original
    }
  })

  it("fails open when Redis is unreachable", async () => {
    // Dropping every PR update because the rate limiter is down is worse than
    // posting two of them too quickly.
    set.mockRejectedValue(new Error("ECONNREFUSED"))
    await expect(rateLimiterService.checkChannelRateLimit("C123")).resolves.toBe(true)
  })
})

describe("waitForRateLimit", () => {
  it("returns a live slot's remaining milliseconds", async () => {
    pttl.mockResolvedValue(3000)
    await expect(rateLimiterService.waitForRateLimit("C123")).resolves.toBe(3000)
  })

  it("returns a sub-second remainder rather than rounding it to 0", async () => {
    // TTL would answer 0 here, and the caller would retry without sleeping.
    pttl.mockResolvedValue(320)
    await expect(rateLimiterService.waitForRateLimit("C123")).resolves.toBe(320)
  })

  it("clamps a long TTL to maxWait so a job cannot park forever", async () => {
    pttl.mockResolvedValue(600_000)
    await expect(rateLimiterService.waitForRateLimit("C123")).resolves.toBe(config.rateLimit.maxWait)
  })

  it("returns 0 when the key has expired", async () => {
    // -2 is Redis' "no such key".
    pttl.mockResolvedValue(-2)
    await expect(rateLimiterService.waitForRateLimit("C123")).resolves.toBe(0)
  })

  it("returns 0 for a key that exists with no expiry set", async () => {
    // -1 is "key exists, no TTL". Multiplying it would yield a negative wait.
    pttl.mockResolvedValue(-1)
    await expect(rateLimiterService.waitForRateLimit("C123")).resolves.toBe(0)
  })

  it("returns 0 when Redis is unreachable", async () => {
    pttl.mockRejectedValue(new Error("ECONNREFUSED"))
    await expect(rateLimiterService.waitForRateLimit("C123")).resolves.toBe(0)
  })

  it("reads the same key checkChannelRateLimit writes", async () => {
    // A drift between the two key formats would make the wait a permanent no-op.
    pttl.mockResolvedValue(1)
    await rateLimiterService.waitForRateLimit("C999")
    expect(pttl).toHaveBeenCalledWith("rate_limit:channel:C999")
  })
})

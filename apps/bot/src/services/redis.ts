import Redis, { type RedisOptions } from "ioredis"

import { config } from "@/config"
import { logger } from "@/utils/logger"

const CLIENT_OPTIONS: RedisOptions = {
  lazyConnect: true,
  family: 4,
  connectTimeout: 10_000,
  commandTimeout: 5_000,
  keepAlive: 30_000,
  maxRetriesPerRequest: 5,
  enableReadyCheck: true,
  enableOfflineQueue: true,
}

/** Client states in which a connection attempt is already under way, so waiting beats connect(). */
const IN_FLIGHT = new Set(["connecting", "connect", "reconnecting"])

// Each script runs as one step inside Redis, so nothing can land between its read and its write.
// Deleting by value means a holder whose lease lapsed cannot remove the lease a successor took.
const DELETE_WHEN_EQUAL = `
if redis.call('get', KEYS[1]) ~= ARGV[1] then return 0 end
return redis.call('del', KEYS[1])`
// Joining is allowed only once the set has been opened; the answer is SADD's "was it new".
const JOIN_OPEN_SET = `
if redis.call('exists', KEYS[1]) == 0 then return 0 end
local fresh = redis.call('sadd', KEYS[1], ARGV[1])
redis.call('expire', KEYS[1], ARGV[2])
return fresh`

type Command<T> = (client: Redis) => Promise<T>

export class RedisService {
  private static instance: RedisService
  private readonly client: Redis
  private readying: Promise<void> | null = null

  private constructor() {
    this.client = new Redis(config.redis.url, CLIENT_OPTIONS)
    this.client
      .on("connect", () => logger.info("Redis connected"))
      .on("close", () => logger.warn("Redis connection closed"))
      .on("error", (error) => logger.error("Redis connection error", { error }))
  }

  public static getInstance(): RedisService {
    RedisService.instance ??= new RedisService()
    return RedisService.instance
  }

  public getClient(): Redis {
    return this.client
  }

  public get(key: string): Promise<string | null> {
    return this.soft("GET", key, null, (c) => c.get(key))
  }

  /** `get` for callers that must tell an absent key (`null`) apart from an outage (throws). */
  public getStrict(key: string): Promise<string | null> {
    return this.strict((c) => c.get(key))
  }

  /**
   * Read-and-delete as one GETDEL, throwing on failure. For a value that may be consumed once
   * (an OAuth state nonce): two racing callers cannot both see it, and an outage fails closed.
   */
  public getDelStrict(key: string): Promise<string | null> {
    return this.strict((c) => c.getdel(key))
  }

  /** The parsed value, or `null` when it is absent, unreadable or not valid JSON. */
  public async getJSON<T>(key: string): Promise<T | null> {
    const raw = await this.get(key)
    if (raw === null) return null
    try {
      return JSON.parse(raw) as T
    } catch (error) {
      logger.error("Redis value is not valid JSON", { error, key })
      return null
    }
  }

  public set(key: string, value: string, ttlSeconds?: number): Promise<boolean> {
    return this.soft("SET", key, false, async (c) => {
      await (ttlSeconds ? c.set(key, value, "EX", ttlSeconds) : c.set(key, value))
      return true
    })
  }

  public setJSON(key: string, value: unknown, ttlSeconds?: number): Promise<boolean> {
    return this.set(key, JSON.stringify(value), ttlSeconds)
  }

  /** Adds the members and resets the set's expiry in a single MULTI. */
  public saddWithTtl(key: string, ttlSeconds: number, ...members: string[]): Promise<boolean> {
    return this.soft("SADD", key, false, async (c) => {
      await c
        .multi()
        .sadd(key, ...members)
        .expire(key, ttlSeconds)
        .exec()
      return true
    })
  }

  /** True only when the set already existed and `member` was not in it yet; false on an error. */
  public saddIfExists(key: string, member: string, ttlSeconds: number): Promise<boolean> {
    return this.soft("SADD if exists", key, false, async (c) => {
      return (await c.eval(JOIN_OPEN_SET, 1, key, member, String(ttlSeconds))) === 1
    })
  }

  /** True when this call created the key; false when it existed or Redis failed. */
  public setnx(key: string, value: string, ttlSeconds?: number): Promise<boolean> {
    return this.soft("SETNX", key, false, (c) => claim(c, key, value, ttlSeconds))
  }

  /**
   * `setnx` that throws instead of answering false on a failure, for a caller that treats a held
   * key and a broken Redis differently (skip on the first, carry on without the lock on the second).
   */
  public setnxStrict(key: string, value: string, ttlSeconds?: number): Promise<boolean> {
    return this.strict((c) => claim(c, key, value, ttlSeconds))
  }

  /** Deletes `key` only while it still holds `expected`; true when it deleted. */
  public delIfEqual(key: string, expected: string): Promise<boolean> {
    return this.soft("DEL if equal", key, false, async (c) => {
      return (await c.eval(DELETE_WHEN_EQUAL, 1, key, expected)) === 1
    })
  }

  /**
   * Every key matching `pattern`, found by SCAN rather than KEYS so a big keyspace never blocks
   * Redis. A key can come back in more than one batch, hence the set.
   */
  public scanKeys(pattern: string): Promise<string[]> {
    return this.strict(async (c) => {
      const found = new Set<string>()
      for await (const batch of c.scanStream({ match: pattern, count: 100 })) {
        for (const key of batch as string[]) found.add(key)
      }
      return [...found]
    })
  }

  /** Deletes the keys; true when the command ran, false on an error. */
  public del(...keys: string[]): Promise<boolean> {
    if (keys.length === 0) return Promise.resolve(true)
    return this.soft("DEL", keys[0], false, async (c) => {
      await c.del(...keys)
      return true
    })
  }

  public ping(): Promise<boolean> {
    return this.soft("PING", undefined, false, async (c) => (await c.ping()) === "PONG")
  }

  public async disconnect(): Promise<void> {
    try {
      this.client.disconnect()
    } catch (error) {
      logger.error("Redis disconnect failed", { error })
      return
    }
    logger.info("Redis disconnected")
  }

  private async strict<T>(command: Command<T>): Promise<T> {
    await this.whenReady()
    return command(this.client)
  }

  /** The fail-soft path: a connection or command failure is logged and answered with `fallback`. */
  private async soft<T>(label: string, key: string | undefined, fallback: T, command: Command<T>): Promise<T> {
    try {
      return await this.strict(command)
    } catch (error) {
      logger.error(`Redis ${label} failed`, { error, key })
      return fallback
    }
  }

  /** Settles once the client accepts commands. Callers arriving meanwhile share the same wait. */
  private whenReady(): Promise<void> {
    if (this.client.status === "ready") return Promise.resolve()
    this.readying ??= this.connectOrAwait().finally(() => {
      this.readying = null
    })
    return this.readying
  }

  private connectOrAwait(): Promise<void> {
    if (!IN_FLIGHT.has(this.client.status)) return this.client.connect()
    return new Promise((resolve, reject) => {
      const settle = (error?: Error) => {
        this.client.off("ready", settle)
        this.client.off("error", settle)
        if (error) reject(error)
        else resolve()
      }
      this.client.once("ready", settle)
      this.client.once("error", settle)
    })
  }
}

/** SET NX, with EX in the same command when a TTL is given, so the key never exists unexpiring. */
async function claim(client: Redis, key: string, value: string, ttlSeconds?: number): Promise<boolean> {
  if (!ttlSeconds) return (await client.setnx(key, value)) === 1
  return (await client.set(key, value, "EX", ttlSeconds, "NX")) === "OK"
}

export const redisService = RedisService.getInstance()

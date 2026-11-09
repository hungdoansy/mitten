// Populate the env vars that src/config validates at import time so any module
// pulling in `@/config` loads without throwing. Values are dummies — tests that
// need real behavior mock the relevant service instead.
const REQUIRED_ENV = {
  NODE_ENV: "test",
  SLACK_BOT_TOKEN: "xoxb-test",
  SLACK_SIGNING_SECRET: "test-signing-secret",
  GITHUB_CLIENT_ID: "test-client-id",
  GITHUB_CLIENT_SECRET: "test-client-secret",
  GITHUB_APP_ID: "123456",
  GITHUB_PRIVATE_KEY: "test-private-key",
  GITHUB_WEBHOOK_SECRET: "test-webhook-secret",
  POSTGRES_USER: "test",
  POSTGRES_PASSWORD: "test",
  POSTGRES_DB: "test",
  DATABASE_URL: "postgresql://test:test@localhost:5432/test",
  REDIS_URL: "redis://localhost:6379",
  ENCRYPTION_KEY: "test-encryption-key-32-bytes-long!!",
}

for (const [key, value] of Object.entries(REQUIRED_ENV)) {
  if (!process.env[key]) process.env[key] = value
}

// Loading the real Bull opens Redis connections at import (`services/queue` builds its queues
// then), and ioredis retries them forever: with no Redis, as in CI, Jest then never exits and the
// job runs to its timeout. Fail the test file at once instead. A test that means to exercise
// queues mocks `bull` itself (`services/queue/__tests__/queue-service.test.ts`), which replaces this.
jest.mock("bull", () => {
  throw new Error(
    "This test loaded the real Bull, which connects to Redis. Mock @/services/outbox or @/services/queue in it."
  )
})

// The same for Redis: `services/redis` connects on its first command, and a fire-and-forget call
// (`void noteUser(...)`) can make that first command after the test has ended. This stand-in opens
// no socket and rejects every command, so such a call fails in its test instead of hanging Jest. A
// test that needs a client mocks `@/services/redis`, or `ioredis` itself, which replaces this.
jest.mock("ioredis", () => {
  const { EventEmitter } = require("node:events")
  const refuse = () =>
    Promise.reject(
      new Error("This test reached the real Redis. Mock @/services/redis, or the service calling it, in it.")
    )
  function OfflineRedis() {
    const emitter = new EventEmitter()
    return new Proxy(emitter, {
      get(target, prop) {
        if (prop in target) return typeof target[prop] === "function" ? target[prop].bind(target) : target[prop]
        if (prop === "status") return "wait"
        if (prop === "then") return undefined
        return refuse
      },
    })
  }
  return { __esModule: true, default: OfflineRedis, Redis: OfflineRedis }
})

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

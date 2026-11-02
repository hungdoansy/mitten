import path from "node:path"

import dotenv from "dotenv"

import { readEnv } from "@/config/env"
import { type ProvidersConfig, resolveProviders } from "@/config/providers"

/**
 * The workspace root holds the single `.env`, and this file sits four levels below it under
 * both runtimes: `apps/bot/src/config` under tsx and `apps/bot/dist/config` after tsc, which
 * is why one fixed depth works for both.
 *
 * Anchored to `__dirname` rather than left as a bare `dotenv.config()`, which resolves against
 * `process.cwd()`. `pnpm --filter @mitten/bot dev` sets cwd to `apps/bot`, so the bare call
 * silently finds no file and every secret then reads as missing — a cwd bug wearing a
 * credentials error's clothes.
 *
 * In the container this resolves above the filesystem root and matches nothing. That is
 * harmless: dotenv no-ops on a missing path, and compose injects the environment directly.
 * Do not read this as `.env` loading working inside the image.
 */
dotenv.config({ path: path.resolve(__dirname, "../../../../.env") })

interface Config {
  database: {
    url: string
    user: string
    password: string
    db: string
  }
  app: {
    port: number
    nodeEnv: string
    appEnv: string
    logLevel: string
    baseUrl: string
    version: string
    encryptionKey: string
    httpDrainTimeoutMs: number
  }
  slack: {
    botToken: string
    signingSecret: string
  }
  providers: ProvidersConfig
  redis: {
    url: string
  }
  queue: {
    concurrency: number
    retryAttempts: number
    retryDelay: number
  }
  rateLimit: {
    channelDelay: number
    maxWait: number
  }
  console: {
    /** Signs the console's per-request JWTs (CONSOLE_API_SECRET). Empty means no console: `/admin` answers 404. */
    apiSecret: string
    /** Who may act through `/admin` (CONSOLE_ADMIN_EMAILS), lowercased. Checked again here, not only at sign-in. */
    adminEmails: string[]
    /** The console's public URL (CONSOLE_URL), for links in admin DMs; empty when unset. */
    url: string
  }
}

/**
 * Deployment tier — which cluster this process is, independent of `NODE_ENV`.
 *
 * `NODE_ENV` is a binary the Node ecosystem reads as "is this a built artifact"; it drives the
 * log format (`src/utils/logger.ts`) and library optimizations, and the Dockerfile pins it to
 * `production`. Which tier we are on is a different question. Conflating the two is what put
 * per-query Prisma SQL and unparsed text logs into the log pipeline: a deployment set
 * `NODE_ENV=development` to label its tier, and silently got developer-formatted logs with it.
 *
 * Deliberately does NOT fall back to `NODE_ENV` — falling back would re-couple the two, so
 * setting `NODE_ENV=production` alone would also relabel the tier.
 * An unset or blank value means "not the production tier", which is the safe default: an empty
 * string from a deployment's env file resolves to `development`, not to a surprise production gate.
 */
export function resolveAppEnv(raw: string | undefined): string {
  return raw?.trim().toLowerCase() || "development"
}

function validateConfig(): Config {
  const { env, problems } = readEnv(process.env)
  // Provider vars are conditional (a group is all-or-nothing), so they are checked apart from
  // the schema — but reported in the same error, so one failed boot names every gap.
  const { providers, errors } = resolveProviders(process.env)
  if (!env || errors.length > 0) {
    throw new Error([...problems, ...errors].join("; "))
  }

  return {
    slack: {
      botToken: env.SLACK_BOT_TOKEN,
      signingSecret: env.SLACK_SIGNING_SECRET,
    },
    providers,
    database: {
      url: env.DATABASE_URL,
      user: env.POSTGRES_USER,
      password: env.POSTGRES_PASSWORD,
      db: env.POSTGRES_DB,
    },
    redis: {
      url: env.REDIS_URL,
    },
    queue: {
      concurrency: 5,
      retryAttempts: 3,
      retryDelay: 5000,
    },
    rateLimit: {
      channelDelay: 1000,
      maxWait: 30000,
    },
    console: {
      apiSecret: env.CONSOLE_API_SECRET,
      adminEmails: env.CONSOLE_ADMIN_EMAILS,
      url: env.CONSOLE_URL,
    },
    app: {
      port: env.PORT,
      nodeEnv: env.NODE_ENV,
      appEnv: resolveAppEnv(env.APP_ENV),
      logLevel: env.LOG_LEVEL,
      baseUrl: env.BASE_URL,
      version: env.APP_VERSION,
      encryptionKey: env.ENCRYPTION_KEY,
      // Cap the in-flight HTTP drain on shutdown so backend teardown
      // (queues/Redis/Prisma) still runs before the container's stop timeout.
      httpDrainTimeoutMs: 5000,
    },
  }
}

export const config = validateConfig()

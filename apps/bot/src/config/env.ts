import { z } from "zod"

/**
 * The flat env vars the bot reads, and what each must look like.
 *
 * Kept pure and apart from `config/index.ts`, like `providers.ts`, so it can be tested without
 * re-importing the config module. Provider groups (`GITHUB_*`, `GITLAB_*`) are not here: they
 * are all-or-nothing groups whose names depend on which hosts are on, which `resolveProviders`
 * checks by hand.
 */

type Env = Record<string, string | undefined>

/** Shared with the console's session secret floor: an HS256 key shorter than its hash is guessable. */
export const MIN_CONSOLE_API_SECRET_LENGTH = 32
export const MIN_ENCRYPTION_KEY_LENGTH = 32

const LOG_LEVELS = ["error", "warn", "info", "http", "verbose", "debug", "silly"] as const

const PORT_ERROR = "must be a port number between 1 and 65535"

const EnvSchema = z.object({
  SLACK_BOT_TOKEN: z.string(),
  SLACK_SIGNING_SECRET: z.string(),

  POSTGRES_USER: z.string(),
  POSTGRES_PASSWORD: z.string(),
  POSTGRES_DB: z.string(),
  DATABASE_URL: z.string(),

  REDIS_URL: z.string().regex(/^rediss?:\/\//, "must start with redis:// or rediss://"),

  PORT: z.coerce
    .number({ error: PORT_ERROR })
    .int({ error: PORT_ERROR })
    .min(1, { error: PORT_ERROR })
    .max(65535, { error: PORT_ERROR })
    .default(7060),
  NODE_ENV: z.string().default("development"),
  /** See `resolveAppEnv` in `config/index.ts`; never falls back to `NODE_ENV`. */
  APP_ENV: z.string().optional(),
  LOG_LEVEL: z.enum(LOG_LEVELS, { error: `must be one of ${LOG_LEVELS.join(", ")}` }).default("info"),
  BASE_URL: z
    .url({ protocol: /^https?$/, error: "must be an http:// or https:// URL" })
    .default("http://localhost:7060"),
  /** The release tag the image was built from (Dockerfile ARG); "dev" when run from source. */
  APP_VERSION: z.string().default("dev"),
  /**
   * Required only when account linking is on; `resolveProviders` checks that. Its SHA-256 is the
   * AES key, which is sound only for a random key: a short or memorable one could be guessed
   * offline from a database dump, so it must be as long as `openssl rand -hex 16` prints.
   */
  ENCRYPTION_KEY: z
    .string()
    .trim()
    .refine((key) => key === "" || key.length >= MIN_ENCRYPTION_KEY_LENGTH, {
      error: `must be at least ${MIN_ENCRYPTION_KEY_LENGTH} characters; generate one with \`openssl rand -hex 32\``,
    })
    .default(""),

  /** Empty means no console: `/admin` answers 404. */
  CONSOLE_API_SECRET: z
    .string()
    .trim()
    .refine((secret) => secret === "" || secret.length >= MIN_CONSOLE_API_SECRET_LENGTH, {
      error: `must be at least ${MIN_CONSOLE_API_SECRET_LENGTH} characters`,
    })
    .default(""),
  /** The console's public URL, linked from the approval DMs mitten sends admins. Empty: no link. */
  CONSOLE_URL: z
    .string()
    .trim()
    .refine((url) => url === "" || /^https?:\/\/[^\s/]+/.test(url), { error: "must be an http:// or https:// URL" })
    .transform((url) => url.replace(/\/+$/, ""))
    .default(""),
  /** Comma-separated; empty means nobody may act through `/admin`. */
  CONSOLE_ADMIN_EMAILS: z
    .string()
    .default("")
    .transform((raw) =>
      raw
        .split(",")
        .map((email) => email.trim().toLowerCase())
        .filter(Boolean)
    ),
})

export type ParsedEnv = z.output<typeof EnvSchema>

/**
 * Every problem at once, so one failed boot names every gap. An empty string counts as unset,
 * as it always has: a blank line in a deployment's env file is not a value.
 */
export function readEnv(env: Env): { env: ParsedEnv; problems: [] } | { env: null; problems: string[] } {
  const raw = Object.fromEntries(Object.keys(EnvSchema.shape).map((name) => [name, env[name] || undefined]))
  const parsed = EnvSchema.safeParse(raw)
  if (parsed.success) return { env: parsed.data, problems: [] }

  const missing: string[] = []
  const invalid: string[] = []
  for (const issue of parsed.error.issues) {
    const name = String(issue.path[0])
    if (raw[name] === undefined) missing.push(name)
    else invalid.push(`${name} ${issue.message}`)
  }
  return {
    env: null,
    problems: [
      ...(missing.length > 0 ? [`Missing required environment variables: ${missing.join(", ")}`] : []),
      ...invalid,
    ],
  }
}

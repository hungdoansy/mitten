import { z } from "zod"

/**
 * The console's single reader of `process.env`, mirroring the rule the bot follows:
 * nothing else in this app touches the environment directly.
 *
 * **Read lazily, per access.** Every field is a getter, so a missing secret throws
 * where it is used rather than when the module is imported. That is the repo's
 * standing convention ("Config reads are lazy on purpose so a value is read fresh on
 * each call rather than frozen at construction"), and here it is also load-bearing:
 * `next build` imports every route module to collect page data, so a config that
 * throws at import makes the build require production secrets it has no business
 * holding.
 *
 * It still fails closed. A request that needs a missing secret gets an error naming
 * the variable, and no code path substitutes a default for one.
 *
 * Secrets plus the two facts that decide who may sign in: the Slack workspace and the
 * admin allowlist. Both differ per deployment, so they are env, not code. See
 * docs/solutions/conventions/config-lives-in-code-env-carries-only-secrets.md.
 */

/** A working day: long enough not to interrupt an admin mid-task, short enough that a leaked cookie is not indefinite. */
const SESSION_MAX_AGE_SECONDS = 12 * 60 * 60

/** An HS256 key shorter than its hash is guessable; one leaked cookie could be brute-forced into forged sessions. */
const secret = z.string().min(32, { error: "must be at least 32 characters; generate one with `openssl rand -hex 32`" })

/**
 * Hosts where plain http to the bot stays off the open internet: loopback, a single-label name
 * (a compose service such as `app`), or a private IPv4 address. Every request carries an admin's
 * token and the answer holds workspace data, so anywhere else it must be https.
 */
function isPrivateHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase()
  if (host === "localhost" || host === "::1" || (!host.includes(".") && !host.includes(":"))) return true
  const octets = host.split(".").map(Number)
  if (octets.length !== 4 || octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) return false
  const [a = 0, b = 0] = octets
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}

/** What each env var the console reads must look like. Optional ones resolve to their fallback here. */
const ENV = z.object({
  APP_ENV: z.string().default("development"),
  CONSOLE_ADMIN_EMAILS: z
    .string()
    .default("")
    .transform((raw) =>
      raw
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    ),
  SLACK_TEAM_ID: z.string().default(""),
  SLACK_CLIENT_ID: z.string(),
  SLACK_CLIENT_SECRET: z.string(),
  BOT_URL: z
    .url({ protocol: /^https?$/, error: "must be an http:// or https:// URL" })
    .refine((url) => url.startsWith("https:") || isPrivateHost(new URL(url).hostname), {
      error: "must be https:// unless the bot is on this machine or a private network",
    })
    .transform((url) => url.replace(/\/+$/, "")),
  CONSOLE_API_SECRET: secret,
  CONSOLE_SESSION_SECRET: secret,
})

type EnvName = keyof typeof ENV.shape

/**
 * One variable, checked against its schema at the moment it is read. A blank value counts as
 * unset, so it takes the fallback or, with none, fails as missing.
 */
function read<K extends EnvName>(name: K): z.output<(typeof ENV.shape)[K]> {
  const raw = process.env[name]?.trim() || undefined
  const parsed = ENV.shape[name].safeParse(raw)
  if (parsed.success) return parsed.data as z.output<(typeof ENV.shape)[K]>
  if (raw === undefined) throw new Error(`Missing required environment variable: ${name}`)
  throw new Error(`${name} ${parsed.error.issues[0]?.message ?? "is invalid"}`)
}

export const config = {
  /** Deployment tier, the same `APP_ENV` the bot reads. */
  get appEnv(): string {
    return read("APP_ENV")
  },
  /**
   * Whether the session cookie carries `Secure`. Off only under `next dev`, the local http
   * origin where it would stop the cookie being set. Keyed on NODE_ENV rather than APP_ENV:
   * a self-hoster's `.env` copied from `.env.example` says APP_ENV=development, and that
   * must not strip `Secure` from a production console. `next start` always runs production.
   */
  get secureCookies(): boolean {
    return process.env.NODE_ENV !== "development"
  },
  /**
   * Emails allowed into the console (CONSOLE_ADMIN_EMAILS). Empty means nobody: an
   * unset allowlist refuses every sign-in rather than admitting the whole workspace.
   */
  get adminEmails(): string[] {
    return read("CONSOLE_ADMIN_EMAILS")
  },
  slack: {
    /**
     * The workspace id (`T…`) sign-ins must come from (SLACK_TEAM_ID). Empty means
     * unconfigured, and the console then authenticates nobody.
     */
    get teamId(): string {
      return read("SLACK_TEAM_ID")
    },
    get clientId(): string {
      return read("SLACK_CLIENT_ID")
    },
    get clientSecret(): string {
      return read("SLACK_CLIENT_SECRET")
    },
  },
  bot: {
    /** Where the console reaches the bot's `/admin` API (BOT_URL), e.g. `http://bot:7060` in compose. */
    get url(): string {
      return read("BOT_URL")
    },
    /** Signs the per-request JWTs the bot checks (CONSOLE_API_SECRET); the same value on both. */
    get apiSecret(): string {
      return read("CONSOLE_API_SECRET")
    },
  },
  session: {
    /**
     * Signs the session cookie. Deliberately NOT `ENCRYPTION_KEY`: that value derives
     * the AES-256-GCM key for the bot's stored provider tokens, and handing it to a
     * second, web-facing deployment would make a console compromise a decryption of
     * every one of them.
     */
    get secret(): string {
      return read("CONSOLE_SESSION_SECRET")
    },
    /** Carried inside the signed payload, since a cookie's own expiry is client-controlled. */
    maxAgeSeconds: SESSION_MAX_AGE_SECONDS,
  },
}

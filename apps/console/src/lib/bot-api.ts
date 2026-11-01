import { type ActionResult, ADMIN_JWT_AUDIENCE, ADMIN_JWT_TTL_SECONDS } from "@mitten/wire"
import { SignJWT } from "jose"

import type { SessionPayload } from "@/lib/auth/session"
import { config } from "@/lib/config"

/**
 * The console's only way to read or change anything: the bot's `/admin` API.
 *
 * Every call carries a JWT minted here for that one call, naming the signed-in admin. The browser
 * never sees it and never talks to the bot; the bot checks it, and the admin list, again.
 */

/** `status` is the bot's HTTP status, or null when it never answered. */
export type BotResult<T> = { ok: true; data: T } | { ok: false; status: number | null; error: string }

type Query = Record<string, string | string[] | undefined>

/** How long a read waits for the bot before the page says it did not answer. */
const DEFAULT_TIMEOUT_MS = 15_000

export async function mintToken(session: SessionPayload, now = Date.now()): Promise<string> {
  const iat = Math.floor(now / 1000)
  return new SignJWT({ email: session.email })
    .setProtectedHeader({ alg: "HS256" })
    .setAudience(ADMIN_JWT_AUDIENCE)
    .setSubject(session.slackUserId)
    .setIssuedAt(iat)
    .setExpirationTime(iat + ADMIN_JWT_TTL_SECONDS)
    .sign(new TextEncoder().encode(config.bot.apiSecret))
}

/** Plain words for a refusal, naming what to fix where the cause is configuration. */
export function refusal(status: number, error: string | undefined): string {
  if (status === 401) return "The bot refused the console's token. Check that CONSOLE_API_SECRET is the same on both."
  if (status === 403) return "The bot does not list you as an admin. Check CONSOLE_ADMIN_EMAILS on the bot."
  if (status === 404 && error === "Not found") {
    return "The bot has no admin API here. Set CONSOLE_API_SECRET on the bot, or check BOT_URL."
  }
  return error || `The bot answered ${status}.`
}

async function call<T>(
  session: SessionPayload,
  method: "GET" | "POST",
  path: string,
  init: { query?: Query; body?: unknown; timeoutMs?: number } = {}
): Promise<BotResult<T>> {
  const qs = new URLSearchParams()
  for (const [key, value] of Object.entries(init.query ?? {})) {
    if (typeof value === "string") qs.set(key, value)
  }
  const url = `${config.bot.url}/admin${path}${qs.size ? `?${qs}` : ""}`

  let res: Response
  try {
    res = await fetch(url, {
      method,
      headers: {
        authorization: `Bearer ${await mintToken(session)}`,
        ...(init.body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      cache: "no-store",
      signal: AbortSignal.timeout(init.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    })
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError"
    return {
      ok: false,
      status: null,
      error: timedOut ? "The bot did not answer in time." : "The bot could not be reached. Check that it is running.",
    }
  }

  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null
  if (!res.ok) return { ok: false, status: res.status, error: refusal(res.status, body?.error) }
  if (body === null)
    return { ok: false, status: res.status, error: "The bot answered with something that is not JSON." }
  return { ok: true, data: body }
}

export function botGet<T>(session: SessionPayload, path: string, query?: Query): Promise<BotResult<T>> {
  return call<T>(session, "GET", path, { query })
}

/** A write. Any failure, the bot being down included, comes back as an answer the admin reads. */
export async function botAction(
  session: SessionPayload,
  path: string,
  body?: unknown,
  timeoutMs?: number
): Promise<ActionResult> {
  const result = await call<ActionResult>(session, "POST", path, { body: body ?? {}, timeoutMs })
  return result.ok ? result.data : { ok: false, message: result.error }
}

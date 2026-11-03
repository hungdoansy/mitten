import { ADMIN_JWT_AUDIENCE, ADMIN_JWT_TTL_SECONDS } from "@mitten/wire"
import { SignJWT } from "jose"

import type { McpConfig } from "@/config"

/**
 * The server's only way to read or change anything: the bot's `/admin` API, exactly as the
 * console calls it (`apps/console/src/lib/bot-api.ts`). Every call carries a JWT minted for that
 * one call, naming the configured admin; the bot checks it and its admin list again.
 */

export type BotResult = { ok: true; data: unknown } | { ok: false; error: string }

export interface BotRequest {
  method: "GET" | "POST"
  path: string
  query?: Record<string, string | number | boolean | undefined>
  body?: unknown
}

const TIMEOUT_MS = 15_000

export async function mintToken(config: McpConfig, now = Date.now()): Promise<string> {
  const iat = Math.floor(now / 1000)
  return new SignJWT({ email: config.MITTEN_ADMIN_EMAIL })
    .setProtectedHeader({ alg: "HS256" })
    .setAudience(ADMIN_JWT_AUDIENCE)
    .setSubject(config.MITTEN_ADMIN_SLACK_ID)
    .setIssuedAt(iat)
    .setExpirationTime(iat + ADMIN_JWT_TTL_SECONDS)
    .sign(new TextEncoder().encode(config.CONSOLE_API_SECRET))
}

/** Plain words for a refusal, naming what to fix where the cause is configuration. */
export function refusal(status: number, error: string | undefined): string {
  if (status === 401) return "The bot refused the token. Check that CONSOLE_API_SECRET is the bot's."
  if (status === 403)
    return "The bot does not list MITTEN_ADMIN_EMAIL as an admin. Check CONSOLE_ADMIN_EMAILS on the bot."
  if (status === 404 && error === "Not found") {
    return "The bot has no admin API here. Set CONSOLE_API_SECRET on the bot, or check MITTEN_BOT_URL."
  }
  return error || `The bot answered ${status}.`
}

export async function callBot(config: McpConfig, request: BotRequest): Promise<BotResult> {
  const qs = new URLSearchParams()
  for (const [key, value] of Object.entries(request.query ?? {})) {
    if (value !== undefined && value !== "") qs.set(key, String(value))
  }
  const url = `${config.MITTEN_BOT_URL}/admin${request.path}${qs.size ? `?${qs}` : ""}`

  let res: Response
  try {
    res = await fetch(url, {
      method: request.method,
      headers: {
        authorization: `Bearer ${await mintToken(config)}`,
        ...(request.body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError"
    return {
      ok: false,
      error: timedOut
        ? "The bot did not answer in time."
        : `The bot could not be reached at ${config.MITTEN_BOT_URL}. Check that it is running.`,
    }
  }

  const body = (await res.json().catch(() => null)) as { error?: string } | null
  if (!res.ok) return { ok: false, error: refusal(res.status, body?.error) }
  if (body === null) return { ok: false, error: "The bot answered with something that is not JSON." }
  return { ok: true, data: body }
}

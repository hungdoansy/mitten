import { isAdmin } from "@/lib/auth/require-admin"
import { config } from "@/lib/config"

/**
 * The decision the callback makes, extracted from the route so it is testable
 * without a request object. Every refusal is a distinct reason rather than a
 * boolean, because they have unrelated causes and unrelated fixes.
 */
export type ExchangeOutcome =
  | { ok: true; email: string; slackUserId: string }
  | { ok: false; reason: "exchange-failed" }
  | { ok: false; reason: "wrong-workspace"; got: string }
  | { ok: false; reason: "no-email" }
  | { ok: false; reason: "not-admin"; email: string }
  | { ok: false; reason: "workspace-unconfigured" }

/** Shape of the fields this flow reads from Slack's OpenID token response. */
export interface SlackTokenResponse {
  ok?: boolean
  id_token?: string
  error?: string
}

/** The claims this flow reads out of the id_token. */
export interface SlackIdClaims {
  email?: string
  email_verified?: boolean
  sub?: string
  "https://slack.com/team_id"?: string
}

/**
 * Turns a verified id_token's claims into a sign-in decision.
 *
 * The workspace check is the load-bearing one. Without it the allowlist is the only
 * thing standing between any workspace that installs this app and the admin view of
 * this deployment — and an email match is not proof of workspace membership,
 * because any workspace can hold an account with any address.
 *
 * `email_verified` is required for the same reason: an unverified profile email is a
 * string the account holder chose, not something Slack stands behind.
 */
export function decideFromClaims(claims: SlackIdClaims): ExchangeOutcome {
  const expected = config.slack.teamId
  if (!expected) return { ok: false, reason: "workspace-unconfigured" }

  const team = claims["https://slack.com/team_id"]
  if (team !== expected) return { ok: false, reason: "wrong-workspace", got: team ?? "" }

  const email = claims.email
  if (!email || claims.email_verified !== true) return { ok: false, reason: "no-email" }

  if (!isAdmin(email)) return { ok: false, reason: "not-admin", email }

  const slackUserId = claims.sub
  if (!slackUserId) return { ok: false, reason: "no-email" }

  return { ok: true, email, slackUserId }
}

/** Exchanges the authorization code. Split out so the callback route can be tested against a stub. */
export async function exchangeCode(code: string, redirectUri: string): Promise<SlackTokenResponse> {
  const body = new URLSearchParams({
    client_id: config.slack.clientId,
    client_secret: config.slack.clientSecret,
    code,
    grant_type: "authorization_code",
    redirect_uri: redirectUri,
  })

  const res = await fetch("https://slack.com/api/openid.connect.token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  })

  return (await res.json()) as SlackTokenResponse
}

/**
 * Reads the claims out of an id_token.
 *
 * Slack has already validated the token: it was returned directly from the token
 * endpoint over TLS, authenticated with the client secret, rather than arriving via
 * the browser. That is what makes decoding sufficient here — a token that reached
 * this function came from Slack, not from the user agent.
 */
export function claimsFromIdToken(idToken: string): SlackIdClaims | null {
  const parts = idToken.split(".")
  if (parts.length !== 3 || !parts[1]) return null
  try {
    return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as SlackIdClaims
  } catch {
    return null
  }
}

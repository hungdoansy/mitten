// auth-public: this route completes the sign-in flow, so it cannot require a session.
import { cookies } from "next/headers"
import { NextResponse } from "next/server"

import { createSession, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth/session"
import { claimsFromIdToken, decideFromClaims, exchangeCode } from "@/lib/auth/slack-oauth"
import { publicOrigin } from "@/lib/auth/origin"
import { STATE_COOKIE, stateCookieOptions, stateMatches } from "@/lib/auth/state"

/**
 * Refusals land on the sign-in page, which names the reason. Never a redirect back into Slack:
 * that would loop. The page only offers a button, so no refusal can bounce on its own.
 */
function refuse(request: Request, reason: string) {
  return withoutState(
    NextResponse.redirect(new URL(`/sign-in?error=${encodeURIComponent(reason)}`, publicOrigin(request)), 303)
  )
}

/** Every answer clears the state cookie, so one sign-in attempt is one use of it. */
function withoutState(response: NextResponse): NextResponse {
  response.cookies.set(STATE_COOKIE, "", stateCookieOptions(0))
  return response
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const code = url.searchParams.get("code")
  const state = url.searchParams.get("state")

  // First, before anything reaches Slack: a callback this browser did not start is refused.
  if (!stateMatches(state, (await cookies()).get(STATE_COOKIE)?.value)) return refuse(request, "invalid-state")
  if (!code) return refuse(request, "missing-code")

  const redirectUri = new URL("/api/auth/slack/callback", publicOrigin(request)).toString()
  const token = await exchangeCode(code, redirectUri)
  if (!token.ok || !token.id_token) return refuse(request, "exchange-failed")

  const claims = claimsFromIdToken(token.id_token)
  if (!claims) return refuse(request, "exchange-failed")

  const decision = decideFromClaims(claims)
  if (!decision.ok) return refuse(request, decision.reason)

  const response = NextResponse.redirect(new URL("/", publicOrigin(request)))
  response.cookies.set(
    SESSION_COOKIE,
    createSession({ email: decision.email, slackUserId: decision.slackUserId }),
    sessionCookieOptions()
  )
  return withoutState(response)
}

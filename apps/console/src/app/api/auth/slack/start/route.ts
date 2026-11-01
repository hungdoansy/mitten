// auth-public: this route starts the sign-in flow, so it cannot require a session.
import { NextResponse } from "next/server"

import { publicOrigin } from "@/lib/auth/origin"
import { STATE_COOKIE, issueState, stateCookieOptions } from "@/lib/auth/state"
import { config } from "@/lib/config"

/**
 * Sends the admin to Slack with a fresh `state`, kept in a cookie for the callback to check.
 *
 * Scopes are OpenID Connect's, not the bot's: `openid email` is the narrowest grant
 * that returns a verified workspace email, which is the only fact this gate needs
 * about the person signing in.
 */
export async function GET(request: Request) {
  const nonce = issueState()
  const redirectUri = new URL("/api/auth/slack/callback", publicOrigin(request)).toString()

  const authorize = new URL("https://slack.com/openid/connect/authorize")
  authorize.searchParams.set("response_type", "code")
  authorize.searchParams.set("scope", "openid email")
  authorize.searchParams.set("client_id", config.slack.clientId)
  authorize.searchParams.set("state", nonce)
  authorize.searchParams.set("redirect_uri", redirectUri)

  const response = NextResponse.redirect(authorize.toString())
  response.cookies.set(STATE_COOKIE, nonce, stateCookieOptions())
  return response
}

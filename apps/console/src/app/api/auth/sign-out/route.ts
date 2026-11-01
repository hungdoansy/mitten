// auth-public: signing out must work for an expired or non-admin session too; it only clears a cookie.
import { NextResponse } from "next/server"

import { publicOrigin } from "@/lib/auth/origin"
import { SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth/session"

/**
 * Clears the session cookie and lands on the sign-in page, which says so. Signing in again is
 * then a choice, not a silent round trip through Slack that would make signing out look broken. POST only, so a link or a prefetch cannot sign anyone out.
 */
export async function POST(request: Request) {
  const response = NextResponse.redirect(new URL("/sign-in?signed-out=1", publicOrigin(request)), 303)
  response.cookies.set(SESSION_COOKIE, "", { ...sessionCookieOptions(), maxAge: 0 })
  return response
}

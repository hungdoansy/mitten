import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { NextResponse } from "next/server"

import { checkAdmin, type AdminCheck } from "@/lib/auth/require-admin"
import { SESSION_COOKIE, type SessionPayload } from "@/lib/auth/session"

async function currentCheck(): Promise<AdminCheck> {
  const jar = await cookies()
  return checkAdmin(jar.get(SESSION_COOKIE)?.value)
}

/**
 * For layouts and pages. Redirects only the unauthenticated, to the sign-in page; an
 * authenticated non-admin is rendered a terminal 403 by the caller, never sent back through Slack.
 */
export async function requireAdminPage(): Promise<AdminCheck> {
  const check = await currentCheck()
  if (!check.ok && check.reason === "no-session") redirect("/sign-in?expired=1")
  return check
}

/**
 * For server actions. Call this first, before reading input and before any write —
 * the layout check does not run for a server action, and the proxy is never the gate.
 *
 * Returns a plain result rather than a `NextResponse`, because a server action's
 * refusal is rendered inline by the form that called it, not returned over HTTP.
 */
export async function requireAdminAction(): Promise<
  { ok: true; session: SessionPayload } | { ok: false; error: string }
> {
  const check = await currentCheck()
  if (check.ok) return { ok: true, session: check.session }

  return {
    ok: false,
    error:
      check.reason === "no-session"
        ? "Your session has expired. Reload the page to sign in again."
        : "Your Slack account is not on the admin list for this console.",
  }
}

/**
 * For route handlers. Call this first, before reading input and before any write —
 * the layout check does not run for a route handler either.
 */
export async function requireAdminApi(): Promise<{ session: SessionPayload } | { response: NextResponse }> {
  const check = await currentCheck()
  if (check.ok) return { session: check.session }

  const status = check.reason === "no-session" ? 401 : 403
  return {
    response: NextResponse.json({ error: check.reason }, { status }),
  }
}

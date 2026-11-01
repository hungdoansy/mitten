import { NextResponse, type NextRequest } from "next/server"

import { publicOrigin } from "@/lib/auth/origin"
import { SESSION_COOKIE } from "@/lib/auth/session"

/**
 * Named `proxy.ts`, not `middleware.ts`. Next 16 renamed the file and **silently
 * ignores** a leftover `middleware.ts` at build — a gated route would become
 * publicly reachable with no error to read.
 *
 * This is a UX redirect, not the gate. It only notices that no session cookie is
 * present and sends the visitor to the sign-in page; it does not verify the signature, check
 * expiry, or consult the admin allowlist. Every one of those decisions is made again
 * server-side in the layout and in each route handler, because a proxy that is the
 * only gate is one rename away from being no gate.
 */
export function proxy(request: NextRequest) {
  const hasCookie = Boolean(request.cookies.get(SESSION_COOKIE)?.value)
  if (hasCookie) return NextResponse.next()

  // The sign-in page, not Slack itself: a visitor sees where they are and chooses to sign in.
  return NextResponse.redirect(new URL("/sign-in", publicOrigin(request)))
}

// Must be a statically-analysable object literal — Next parses it at compile time, so
// an indirection through another binding fails the build.
//
// api/auth and sign-in are excluded because signing in cannot require a session to reach.
// The trailing extension group excludes public/ assets: without it every file served
// from public/ answers a 307 to sign-in, which breaks them for the sign-in page itself.
// Excluding them leaks nothing — they are static decoration, and every page and route
// that touches data is gated server-side regardless of what this matcher does.
export const config = {
  matcher: ["/((?!api/auth|sign-in|_next/static|_next/image|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|woff2?)$).*)"],
}

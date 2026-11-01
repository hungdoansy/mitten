import { readSession, type SessionPayload } from "@/lib/auth/session"
import { config } from "@/lib/config"

/**
 * The authorization decision, evaluated server-side on every gated request.
 *
 * Two refusals, kept distinct on purpose (R18). A valid session whose subject is not
 * an admin must NOT be redirected to sign-in: they already have a Slack session, so
 * the redirect would re-authenticate them successfully and land them right back
 * here — an infinite loop rather than an answer.
 */
export type AdminCheck =
  | { ok: true; session: SessionPayload }
  | { ok: false; reason: "no-session" }
  | { ok: false; reason: "not-admin"; email: string }
  | { ok: false; reason: "workspace-unconfigured" }

/** Case-insensitive: the env value carries whatever casing a human typed. */
export function isAdmin(email: string): boolean {
  return config.adminEmails.includes(email.trim().toLowerCase())
}

/**
 * Verifying the signature proves the cookie is ours, not that its subject is still an
 * admin. The allowlist is re-read here on every call, so removing someone from
 * CONSOLE_ADMIN_EMAILS and restarting ends their access — otherwise de-provisioning
 * would be a change the live session never consults again (R19).
 */
export function checkAdmin(rawCookie: string | undefined, now = Date.now()): AdminCheck {
  if (!config.slack.teamId) return { ok: false, reason: "workspace-unconfigured" }

  const session = readSession(rawCookie, now)
  if (!session) return { ok: false, reason: "no-session" }
  if (!isAdmin(session.email)) return { ok: false, reason: "not-admin", email: session.email }

  return { ok: true, session }
}

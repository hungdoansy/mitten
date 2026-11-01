import type { ScopeReport } from "@mitten/wire"

import { config } from "@/config"

/**
 * The bot scopes `slack-app-manifest.yml` declares, and the comparison against what the
 * workspace actually granted.
 *
 * A copy rather than a read of the manifest, because the bot image does not ship the repo root.
 * `slack-scopes.test.ts` fails when the two drift.
 */
export const REQUIRED_SCOPES = [
  "app_mentions:read",
  "channels:history",
  "channels:read",
  "chat:write",
  "chat:write.customize",
  "commands",
  "groups:history",
  "groups:read",
  "im:write",
  "reactions:read",
  "reactions:write",
  "users:read",
] as const

/** Which required scopes the workspace has not granted. Order is stable so the UI does not shuffle. */
export function missingScopes(granted: readonly string[]): string[] {
  const held = new Set(granted.map((s) => s.trim()).filter(Boolean))
  return REQUIRED_SCOPES.filter((needed) => !held.has(needed))
}

/** Slack returns granted scopes as a comma-separated header, not in the response body. */
export function parseScopeHeader(header: string | null): string[] {
  if (!header) return []
  return header
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
}

/**
 * Asks Slack what this token actually holds.
 *
 * Uses the bot token rather than the signed-in admin's OAuth token: the question is
 * about the workspace installation, which a user token cannot answer. This is the
 * server-side Slack read the console's whole shape was chosen for — a browser could
 * not make this call without shipping the bot token to it.
 *
 * Never throws. A Slack outage degrades this panel to an error message rather than
 * taking down the page it sits on.
 */
export async function fetchScopeReport(fetchImpl: typeof fetch = fetch): Promise<ScopeReport> {
  try {
    const res = await fetchImpl("https://slack.com/api/auth.test", {
      method: "POST",
      headers: { authorization: `Bearer ${config.slack.botToken}` },
    })

    const granted = parseScopeHeader(res.headers.get("x-oauth-scopes"))
    const body = (await res.json()) as { ok?: boolean; error?: string }

    if (!body.ok) return { ok: false, error: body.error ?? "auth.test failed" }

    return { ok: true, granted, missing: missingScopes(granted) }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "unreachable" }
  }
}

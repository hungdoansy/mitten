import type { LinkedIdentity, ProviderAdapter } from "@/providers/types"

const TIMEOUT_MS = 10_000

export interface GitlabOAuthConfig {
  baseUrl: string
  clientId: string
  clientSecret: string
  /** mitten's own public base URL; the callback lives under it */
  appBaseUrl: string
}

function redirectUri(cfg: GitlabOAuthConfig): string {
  return `${cfg.appBaseUrl}/auth/gitlab/callback`
}

async function postForm(url: string, body: Record<string, string>): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(body).toString(),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
}

/** GitLab's OAuth app flow: authorize, exchange the code, read who the user is, revoke on unlink. */
export function createGitlabOAuth(cfg: GitlabOAuthConfig): NonNullable<ProviderAdapter["oauth"]> {
  return {
    authorizeUrl(state) {
      const params = new URLSearchParams({
        client_id: cfg.clientId,
        redirect_uri: redirectUri(cfg),
        response_type: "code",
        state,
        scope: "read_user",
      })
      return `${cfg.baseUrl}/oauth/authorize?${params.toString()}`
    },

    async exchange(code): Promise<LinkedIdentity> {
      const tokenRes = await postForm(`${cfg.baseUrl}/oauth/token`, {
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        code,
        grant_type: "authorization_code",
        redirect_uri: redirectUri(cfg),
      })
      const token = (await tokenRes.json()) as { access_token?: string; error?: string }
      if (!tokenRes.ok || !token.access_token) {
        throw new Error(`GitLab token exchange failed: ${token.error ?? tokenRes.status}`)
      }

      const userRes = await fetch(`${cfg.baseUrl}/api/v4/user`, {
        headers: { Authorization: `Bearer ${token.access_token}`, Accept: "application/json" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      if (!userRes.ok) throw new Error(`GitLab user lookup failed: ${userRes.status}`)
      const user = (await userRes.json()) as { id: number; username: string; avatar_url?: string }

      return {
        providerUserId: String(user.id),
        username: user.username,
        accessToken: token.access_token,
        ...(user.avatar_url ? { avatarUrl: user.avatar_url } : {}),
      }
    },

    async revoke(accessToken) {
      const res = await postForm(`${cfg.baseUrl}/oauth/revoke`, {
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        token: accessToken,
      })
      if (!res.ok) throw new Error(`GitLab token revocation failed: ${res.status}`)
    },
  }
}

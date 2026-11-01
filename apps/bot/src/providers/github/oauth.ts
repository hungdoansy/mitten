import type { LinkedIdentity, ProviderAdapter } from "@/providers/types"

export interface GithubOAuthConfig {
  /** `https://github.com`, or the Enterprise Server base */
  baseUrl: string
  /** `https://api.github.com`, or `{base}/api/v3` */
  apiUrl: string
  clientId: string
  clientSecret: string
  /** mitten's own public base URL; the callback lives under it */
  appBaseUrl: string
}

/**
 * GitHub's OAuth app flow for account linking: authorize, exchange the code for a user token
 * and read who that user is, and revoke the token on unlink. No scope is requested — linking
 * needs only the public identity GitHub returns for every token.
 */
export function createGithubOAuth(cfg: GithubOAuthConfig): NonNullable<ProviderAdapter["oauth"]> {
  return {
    authorizeUrl(state) {
      const params = new URLSearchParams({
        client_id: cfg.clientId,
        redirect_uri: `${cfg.appBaseUrl}/auth/github/callback`,
        state,
      })
      return `${cfg.baseUrl}/login/oauth/authorize?${params.toString()}`
    },

    async exchange(code): Promise<LinkedIdentity> {
      const tokenRes = await fetch(`${cfg.baseUrl}/login/oauth/access_token`, {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify({ client_id: cfg.clientId, client_secret: cfg.clientSecret, code }),
      })
      const token = (await tokenRes.json().catch(() => ({}))) as { access_token?: string; error?: string }
      if (!tokenRes.ok || !token.access_token) {
        throw new Error(`GitHub token exchange failed: ${token.error ?? tokenRes.status}`)
      }

      const userRes = await fetch(`${cfg.apiUrl}/user`, {
        headers: { Authorization: `Bearer ${token.access_token}`, Accept: "application/vnd.github+json" },
      })
      if (!userRes.ok) throw new Error(`GitHub user lookup failed: ${userRes.status}`)
      const user = (await userRes.json()) as { id: number; login: string; avatar_url?: string | null }

      return {
        providerUserId: String(user.id),
        username: user.login,
        accessToken: token.access_token,
        ...(user.avatar_url ? { avatarUrl: user.avatar_url } : {}),
      }
    },

    async revoke(accessToken) {
      const res = await fetch(`${cfg.apiUrl}/applications/${cfg.clientId}/token`, {
        method: "DELETE",
        headers: {
          Authorization: `Basic ${Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString("base64")}`,
          Accept: "application/vnd.github+json",
        },
        body: JSON.stringify({ access_token: accessToken }),
      })
      if (!res.ok) throw new Error(`GitHub token revocation failed: ${res.status}`)
    },
  }
}

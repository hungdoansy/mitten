import crypto from "node:crypto"

import { config } from "@/config"
import { redisService } from "@/services/redis"
import { logger } from "@/utils/logger"
import type { PrRef, PrSnapshot } from "@/providers/types"

// GitHub App REST access: the installation-token exchange and the PR lookup behind
// the adapter's `getPr`. Account linking (OAuth) is a separate concern and lives in
// `providers/github/oauth.ts`.

/** Standard REST headers for GitHub API calls with a bearer token. */
function githubHeaders(token: string): Record<string, string> {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "User-Agent": "mitten-bot",
  }
}

/** How long an owner without the App installed is remembered as such. */
const NO_INSTALL_TTL_SECONDS = 300

/**
 * Generate a GitHub App JWT and exchange it for an installation access token.
 */
export async function getGitHubAppInstallationToken(owner: string): Promise<string | null> {
  try {
    const cacheKey = `github_app_token:${owner}`
    const cached = await redisService.get(cacheKey)
    if (cached) return cached
    // An owner the App is not installed on stays that way for a while; without this, every link
    // to it costs a signed JWT and two lookups against the App's rate limit.
    const missingKey = `github_app_no_install:${owner}`
    if (await redisService.get(missingKey)) return null

    const github = config.providers.github
    if (!github) return null
    const appId = github.appId
    const rawKey = github.privateKey.replace(/\\n/g, "\n")
    // Handle keys stored as a single line with spaces instead of newlines
    const privateKey = rawKey.includes("\n")
      ? rawKey
      : rawKey
          .replace(/-----BEGIN (.*?)-----\s*/, "-----BEGIN $1-----\n")
          .replace(/\s*-----END (.*?)-----/, "\n-----END $1-----\n")
          .replace(/(.{64})\s/g, "$1\n")

    // Build JWT (Header.Payload.Signature)
    const now = Math.floor(Date.now() / 1000)
    const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url")
    const payload = Buffer.from(JSON.stringify({ iat: now - 60, exp: now + 600, iss: appId })).toString("base64url")
    const signature = crypto
      .sign("sha256", Buffer.from(`${header}.${payload}`), {
        key: privateKey,
        padding: crypto.constants.RSA_PKCS1_PADDING,
      })
      .toString("base64url")
    const jwt = `${header}.${payload}.${signature}`

    // Find installation for the owner (org or user)
    const jwtHeaders = {
      Accept: "application/vnd.github.v3+json",
      Authorization: `Bearer ${jwt}`,
      "User-Agent": "mitten-bot",
    }

    const installRes = await fetch(`${github.apiUrl}/orgs/${owner}/installation`, { headers: jwtHeaders })
    let installId: string | null = null

    if (installRes.ok) {
      const install = (await installRes.json()) as any
      installId = install.id
    } else {
      const orgBody = await installRes.text()
      logger.debug("Org installation lookup failed, trying user", {
        owner,
        httpStatus: installRes.status,
        body: orgBody,
      })

      const userInstallRes = await fetch(`${github.apiUrl}/users/${owner}/installation`, { headers: jwtHeaders })
      if (userInstallRes.ok) {
        const userInstall = (await userInstallRes.json()) as any
        installId = userInstall.id
      } else {
        const userBody = await userInstallRes.text()
        logger.error("Failed to find GitHub App installation for both org and user", {
          owner,
          orgStatus: installRes.status,
          userStatus: userInstallRes.status,
          userBody,
        })
        // Only a definite "not installed" is remembered; a GitHub outage is retried next time.
        if (installRes.status === 404 && userInstallRes.status === 404) {
          await redisService.set(missingKey, "1", NO_INSTALL_TTL_SECONDS)
        }
        return null
      }
    }

    const tokenRes = await fetch(`${github.apiUrl}/app/installations/${installId}/access_tokens`, {
      method: "POST",
      headers: jwtHeaders,
    })
    const tokenData = (await tokenRes.json()) as any
    if (!tokenData.token) {
      logger.error("Failed to create installation access token", { installId, response: tokenData })
      return null
    }

    await redisService.set(cacheKey, tokenData.token, 3300) // 55 min TTL (tokens expire after 60 min)
    return tokenData.token
  } catch (error) {
    logger.error("Failed to get GitHub App installation token", {
      error,
      owner,
    })
    return null
  }
}

/**
 * A PR's current title and state, read with the App's installation token for the repo's owner.
 * `null` when the App is not installed there or cannot see the PR (404/403); a network failure
 * throws, for the caller to decide.
 */
export async function getGithubPr(ref: PrRef): Promise<PrSnapshot | null> {
  const github = config.providers.github
  if (!github) return null
  const [owner, repo] = ref.repoPath.split("/")
  if (!owner || !repo) return null

  const token = await getGitHubAppInstallationToken(owner)
  if (!token) return null

  const res = await fetch(`${github.apiUrl}/repos/${owner}/${repo}/pulls/${ref.number}`, {
    headers: githubHeaders(token),
  })
  if (res.status === 404 || res.status === 403) return null
  if (!res.ok) throw new Error(`GitHub PR lookup failed: ${res.status}`)

  const pr = (await res.json()) as any
  return {
    ref,
    title: typeof pr.title === "string" ? pr.title : "",
    state: pr.merged ? "merged" : pr.state === "closed" ? "closed" : "open",
    draft: pr.draft === true,
    author: { providerUserId: String(pr.user?.id ?? ""), username: pr.user?.login ?? "" },
  }
}

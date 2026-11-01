import { config } from "@/config"
import type { GithubProviderConfig } from "@/config/providers"
import { getGithubPr } from "@/providers/github/api"
import { createGithubOAuth } from "@/providers/github/oauth"
import { matchGithubPrUrls } from "@/providers/github/urls"
import { parseGithubWebhook, verifyGitHubSignature } from "@/providers/github/webhook"
import type { ProviderAdapter } from "@/providers/types"

export function createGithubAdapter(cfg: GithubProviderConfig): ProviderAdapter {
  const host = new URL(cfg.baseUrl).host.toLowerCase()

  return {
    kind: "github",
    host,
    matchUrls: (text) => matchGithubPrUrls(text, host),
    verifyWebhook: (req) => verifyGitHubSignature(req.rawBody, req.headers["x-hub-signature-256"], cfg.webhookSecret),
    parseHeaders: ["x-github-event", "x-github-delivery"],
    parseWebhook: (req) => parseGithubWebhook(req, host),
    getPr: (ref) => getGithubPr(ref),
    ...(cfg.oauth
      ? {
          oauth: createGithubOAuth({
            baseUrl: cfg.baseUrl,
            apiUrl: cfg.apiUrl,
            clientId: cfg.oauth.clientId,
            clientSecret: cfg.oauth.clientSecret,
            appBaseUrl: config.app.baseUrl,
          }),
        }
      : {}),
  }
}

import { config } from "@/config"
import type { GitlabProviderConfig } from "@/config/providers"
import { getMergeRequest } from "@/providers/gitlab/api"
import { confirmGitlabEvent } from "@/providers/gitlab/confirm"
import { createGitlabOAuth } from "@/providers/gitlab/oauth"
import { matchGitlabMrUrls } from "@/providers/gitlab/urls"
import { parseGitlabWebhook, verifyGitlabToken } from "@/providers/gitlab/webhook"
import type { ProviderAdapter } from "@/providers/types"

export function createGitlabAdapter(cfg: GitlabProviderConfig): ProviderAdapter {
  const host = new URL(cfg.baseUrl).host.toLowerCase()
  const api = { baseUrl: cfg.baseUrl, token: cfg.token }

  return {
    kind: "gitlab",
    host,
    matchUrls: (text) => matchGitlabMrUrls(text, host),
    verifyWebhook: (req) => verifyGitlabToken(req, cfg.webhookSecret),
    parseHeaders: ["x-gitlab-event", "x-gitlab-event-uuid"],
    parseWebhook: (req) => parseGitlabWebhook(req, host),
    getPr: (ref) => getMergeRequest(api, ref),
    confirmEvent: (event) => confirmGitlabEvent(api, event),
    ...(cfg.oauth
      ? {
          oauth: createGitlabOAuth({
            baseUrl: cfg.baseUrl,
            clientId: cfg.oauth.clientId,
            clientSecret: cfg.oauth.clientSecret,
            appBaseUrl: config.app.baseUrl,
          }),
        }
      : {}),
  }
}

/**
 * Which git hosts this deployment talks to, decided entirely by which env vars are set.
 *
 * Kept pure and apart from `config/index.ts` so every combination can be tested without
 * re-importing the config module: `index.ts` validates at import time and throws.
 */

export interface ProviderOAuthConfig {
  clientId: string
  clientSecret: string
}

export interface GithubProviderConfig {
  baseUrl: string
  apiUrl: string
  appId: string
  privateKey: string
  webhookSecret: string
  oauth?: ProviderOAuthConfig
}

export interface GitlabProviderConfig {
  baseUrl: string
  token: string
  webhookSecret: string
  oauth?: ProviderOAuthConfig
}

export interface ProvidersConfig {
  github?: GithubProviderConfig
  gitlab?: GitlabProviderConfig
}

type Env = Record<string, string | undefined>

const GITHUB_VARS = ["GITHUB_APP_ID", "GITHUB_PRIVATE_KEY", "GITHUB_WEBHOOK_SECRET"] as const
const GITHUB_OAUTH_VARS = ["GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET"] as const
const GITLAB_VARS = ["GITLAB_TOKEN", "GITLAB_WEBHOOK_SECRET"] as const
const GITLAB_OAUTH_VARS = ["GITLAB_CLIENT_ID", "GITLAB_CLIENT_SECRET"] as const

/** An empty string counts as unset, as it always has for the required-var check. */
function missingFrom(env: Env, names: readonly string[]): string[] {
  return names.filter((name) => !env[name])
}

function stripTrailingSlashes(url: string): string {
  return url.replace(/\/+$/, "")
}

/** github.com's API lives on its own host; GitHub Enterprise Server serves it under `/api/v3`. */
export function githubApiUrl(baseUrl: string): string {
  return new URL(baseUrl).hostname.toLowerCase() === "github.com" ? "https://api.github.com" : `${baseUrl}/api/v3`
}

/**
 * A group of variables is all-or-nothing: none set means "off", all set means "on", anything in
 * between is a mistake worth failing boot over, naming exactly what is missing.
 */
function readGroup(env: Env, label: string, names: readonly string[], errors: string[]): boolean {
  const missing = missingFrom(env, names)
  if (missing.length === names.length) return false
  if (missing.length > 0) {
    errors.push(`${label} is partly configured; missing ${missing.join(", ")}`)
    return false
  }
  return true
}

function readOAuth(
  env: Env,
  label: string,
  names: readonly [string, string],
  providerOn: boolean,
  providerVars: readonly string[],
  errors: string[]
): ProviderOAuthConfig | undefined {
  if (!readGroup(env, `${label} linking`, names, errors)) return undefined
  if (!providerOn) {
    const missing = missingFrom(env, providerVars)
    // A partial provider group already produced its own error; only report the fully-unset case.
    if (missing.length === providerVars.length) {
      errors.push(`${label} linking is set but ${label} is not enabled; missing ${missing.join(", ")}`)
    }
    return undefined
  }
  return { clientId: env[names[0]]!, clientSecret: env[names[1]]! }
}

export function resolveProviders(env: Env): { providers: ProvidersConfig; errors: string[] } {
  const errors: string[] = []
  const providers: ProvidersConfig = {}

  const githubOn = readGroup(env, "GitHub", GITHUB_VARS, errors)
  const githubOAuth = readOAuth(env, "GitHub", GITHUB_OAUTH_VARS, githubOn, GITHUB_VARS, errors)
  if (githubOn) {
    const baseUrl = stripTrailingSlashes(env.GITHUB_BASE_URL || "https://github.com")
    providers.github = {
      baseUrl,
      apiUrl: githubApiUrl(baseUrl),
      appId: env.GITHUB_APP_ID!,
      privateKey: env.GITHUB_PRIVATE_KEY!,
      webhookSecret: env.GITHUB_WEBHOOK_SECRET!,
      ...(githubOAuth ? { oauth: githubOAuth } : {}),
    }
  }

  const gitlabOn = readGroup(env, "GitLab", GITLAB_VARS, errors)
  const gitlabOAuth = readOAuth(env, "GitLab", GITLAB_OAUTH_VARS, gitlabOn, GITLAB_VARS, errors)
  if (gitlabOn) {
    providers.gitlab = {
      baseUrl: stripTrailingSlashes(env.GITLAB_BASE_URL || "https://gitlab.com"),
      token: env.GITLAB_TOKEN!,
      webhookSecret: env.GITLAB_WEBHOOK_SECRET!,
      ...(gitlabOAuth ? { oauth: gitlabOAuth } : {}),
    }
  }

  if (!githubOn && !gitlabOn && errors.length === 0) {
    errors.push(`No provider is enabled; set ${GITHUB_VARS.join(", ")} or ${GITLAB_VARS.join(", ")}`)
  }

  // Linked accounts' tokens are stored encrypted, so linking on any provider needs the key.
  if ((githubOAuth || gitlabOAuth) && !env.ENCRYPTION_KEY) {
    errors.push("Account linking is on; missing ENCRYPTION_KEY")
  }

  return { providers, errors }
}

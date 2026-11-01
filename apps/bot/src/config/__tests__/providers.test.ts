import { resolveProviders } from "@/config/providers"

const GITHUB = {
  GITHUB_APP_ID: "123",
  GITHUB_PRIVATE_KEY: "pem",
  GITHUB_WEBHOOK_SECRET: "gh-hook",
}
const GITHUB_OAUTH = { GITHUB_CLIENT_ID: "gh-id", GITHUB_CLIENT_SECRET: "gh-secret" }
const GITLAB = { GITLAB_TOKEN: "glpat", GITLAB_WEBHOOK_SECRET: "gl-hook" }
const GITLAB_OAUTH = { GITLAB_CLIENT_ID: "gl-id", GITLAB_CLIENT_SECRET: "gl-secret" }

describe("resolveProviders", () => {
  it("enables GitHub alone, defaulting to github.com and its API host", () => {
    const { providers, errors } = resolveProviders(GITHUB)
    expect(errors).toEqual([])
    expect(providers.gitlab).toBeUndefined()
    expect(providers.github).toEqual({
      baseUrl: "https://github.com",
      apiUrl: "https://api.github.com",
      appId: "123",
      privateKey: "pem",
      webhookSecret: "gh-hook",
    })
  })

  it("enables GitLab alone, defaulting to gitlab.com", () => {
    const { providers, errors } = resolveProviders(GITLAB)
    expect(errors).toEqual([])
    expect(providers.github).toBeUndefined()
    expect(providers.gitlab).toEqual({ baseUrl: "https://gitlab.com", token: "glpat", webhookSecret: "gl-hook" })
  })

  it("enables both, each with OAuth when the key is set", () => {
    const { providers, errors } = resolveProviders({
      ...GITHUB,
      ...GITHUB_OAUTH,
      ...GITLAB,
      ...GITLAB_OAUTH,
      ENCRYPTION_KEY: "k",
    })
    expect(errors).toEqual([])
    expect(providers.github?.oauth).toEqual({ clientId: "gh-id", clientSecret: "gh-secret" })
    expect(providers.gitlab?.oauth).toEqual({ clientId: "gl-id", clientSecret: "gl-secret" })
  })

  it("names every missing variable of a partly set GitHub group", () => {
    const { providers, errors } = resolveProviders({ GITHUB_APP_ID: "123", ...GITLAB })
    expect(providers.github).toBeUndefined()
    expect(errors).toEqual(["GitHub is partly configured; missing GITHUB_PRIVATE_KEY, GITHUB_WEBHOOK_SECRET"])
  })

  it("rejects half an OAuth pair", () => {
    const { errors } = resolveProviders({ ...GITLAB, GITLAB_CLIENT_ID: "gl-id", ENCRYPTION_KEY: "k" })
    expect(errors).toEqual(["GitLab linking is partly configured; missing GITLAB_CLIENT_SECRET"])
  })

  it("rejects OAuth without ENCRYPTION_KEY", () => {
    const { errors } = resolveProviders({ ...GITHUB, ...GITHUB_OAUTH })
    expect(errors).toEqual(["Account linking is on; missing ENCRYPTION_KEY"])
  })

  it("does not need ENCRYPTION_KEY when no provider links accounts", () => {
    expect(resolveProviders(GITHUB).errors).toEqual([])
  })

  it("rejects OAuth for a provider that is not enabled", () => {
    const { errors } = resolveProviders({ ...GITLAB, ...GITHUB_OAUTH, ENCRYPTION_KEY: "k" })
    expect(errors).toEqual([
      "GitHub linking is set but GitHub is not enabled; missing GITHUB_APP_ID, GITHUB_PRIVATE_KEY, GITHUB_WEBHOOK_SECRET",
    ])
  })

  it("fails when no provider is enabled", () => {
    const { errors } = resolveProviders({})
    expect(errors).toHaveLength(1)
    expect(errors[0]).toMatch(/^No provider is enabled/)
  })

  it("treats empty strings as unset", () => {
    expect(resolveProviders({ ...GITLAB, GITHUB_APP_ID: "" }).errors).toEqual([])
  })

  it("serves the API under /api/v3 for GitHub Enterprise Server and strips trailing slashes", () => {
    const { providers } = resolveProviders({ ...GITHUB, GITHUB_BASE_URL: "https://ghe.acme.io/" })
    expect(providers.github?.baseUrl).toBe("https://ghe.acme.io")
    expect(providers.github?.apiUrl).toBe("https://ghe.acme.io/api/v3")
  })

  it("keeps a self-managed GitLab base", () => {
    const { providers } = resolveProviders({ ...GITLAB, GITLAB_BASE_URL: "https://gitlab.acme.io//" })
    expect(providers.gitlab?.baseUrl).toBe("https://gitlab.acme.io")
  })
})

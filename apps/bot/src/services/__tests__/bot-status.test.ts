jest.mock("@/providers/registry", () => ({
  enabledAdapters: () => [
    { kind: "github", host: "github.com", oauth: {} },
    { kind: "gitlab", host: "gitlab.example.com" },
  ],
}))

import { config } from "@/config"
import { botStatusService } from "@/services/bot-status"

describe("botStatusService", () => {
  const original = config.app.baseUrl
  afterEach(() => {
    config.app.baseUrl = original
  })

  it("lists each enabled provider's webhook URL, and its callback only when linking is configured", () => {
    config.app.baseUrl = "https://mitten.example.com/"
    const { providers, baseUrl } = botStatusService.snapshot()
    expect(baseUrl).toBe("https://mitten.example.com")
    expect(providers).toEqual([
      {
        kind: "github",
        host: "github.com",
        webhookUrl: "https://mitten.example.com/webhooks/github",
        oauthCallbackUrl: "https://mitten.example.com/auth/github/callback",
      },
      {
        kind: "gitlab",
        host: "gitlab.example.com",
        webhookUrl: "https://mitten.example.com/webhooks/gitlab",
        oauthCallbackUrl: null,
      },
    ])
  })
})

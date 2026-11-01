const mockWebClient = jest.fn()
jest.mock("@slack/web-api", () => ({
  WebClient: function WebClient(this: unknown, ...args: unknown[]) {
    mockWebClient(...args)
    return { chat: { postMessage: jest.fn() } }
  },
}))

import { config } from "@/config"
import { slackSender } from "@/services/slack/sender"

describe("slackSender", () => {
  it("builds one client, with fail-fast retries rather than the SDK's half-hour default", () => {
    const first = slackSender.getClient()
    const second = slackSender.getClient()

    expect(first).toBe(second)
    expect(mockWebClient).toHaveBeenCalledTimes(1)
    expect(mockWebClient).toHaveBeenCalledWith(config.slack.botToken, { retryConfig: { retries: 2 } })
  })
})

const mockSender = { postEphemeral: jest.fn(), post: jest.fn(), delete: jest.fn(), publishHome: jest.fn() }
jest.mock("@/services/slack/sender", () => ({ slackSender: mockSender }))
jest.mock("@/services/slack", () => ({ slackService: { getBotUserId: () => "U_BOT" } }))
jest.mock("@/database/prisma", () => ({ prismaClient: {} }))
jest.mock("@/services/cache", () => ({ cacheService: {} }))
jest.mock("@/services/outbox", () => ({ enqueueNotice: jest.fn() }))
jest.mock("@/services/slack-users", () => ({ noteUser: jest.fn(async () => {}), recordActivity: jest.fn() }))
jest.mock("@/services/linking", () => ({}))
jest.mock("@/utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

import type { App } from "@slack/bolt"

import { VERBS } from "@/services/slack/commands"
import { registerMentionHandlers } from "@/services/slack/handlers/mentions"

type MentionHandler = (args: { event: Record<string, unknown>; client: unknown }) => Promise<void>

function captureHandler(): MentionHandler {
  let handler: MentionHandler | undefined
  const app = { event: (_name: string, fn: MentionHandler) => (handler = fn) } as unknown as App
  registerMentionHandlers(app)
  if (!handler) throw new Error("app_mention handler was not registered")
  return handler
}

describe("app_mention", () => {
  const postEphemeral = mockSender.postEphemeral
  const client = {}

  beforeEach(() => postEphemeral.mockReset())

  it("answers an unrecognized mention with help listing every dispatcher verb", async () => {
    await captureHandler()({
      event: { user: "U1", channel: "C1", text: "<@U_BOT> what can you do?" },
      client,
    })
    const { text } = postEphemeral.mock.calls[0][0] as { text: string }
    for (const verb of VERBS) expect(text).toContain(`/mitten ${verb.usage}`)
  })

  it("replies ephemerally inside the thread the mention came from", async () => {
    await captureHandler()({
      event: { user: "U1", channel: "C1", thread_ts: "100.1", text: "<@U_BOT> help" },
      client,
    })
    expect(postEphemeral).toHaveBeenCalledWith(
      expect.objectContaining({ channel: "C1", user: "U1", thread_ts: "100.1" })
    )
  })

  it("ignores a mention with no user", async () => {
    await captureHandler()({ event: { channel: "C1", text: "<@U_BOT> help" }, client })
    expect(postEphemeral).not.toHaveBeenCalled()
  })
})

jest.mock("@/services/slack", () => ({ slackService: { getBotUserId: () => "U_BOT" } }))
jest.mock("@/database/prisma", () => ({ prismaClient: {} }))
jest.mock("@/services/cache", () => ({ cacheService: {} }))
jest.mock("@/services/outbox", () => ({ enqueueNotice: jest.fn() }))
const mockOnMessageDeleted = jest.fn()
jest.mock("@/services/slack/untrack", () => ({ untrack: jest.fn() }))
jest.mock("@/services/trackings", () => ({
  stopTrackingsInGoneThread: jest.fn(),
  onMessageDeleted: (...args: unknown[]) => mockOnMessageDeleted(...args),
}))
jest.mock("@/utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

import type { App } from "@slack/bolt"

import { registerPrTrackingHandlers } from "@/services/slack/handlers/pr-tracking"
import { REACTIONS } from "@/constants"

type ReactionHandler = (args: { event: Record<string, unknown>; client: unknown }) => Promise<void>

function captureReactionHandler(): ReactionHandler {
  let handler: ReactionHandler | undefined
  const app = {
    event: (name: string, fn: ReactionHandler) => {
      if (name === "reaction_added") handler = fn
    },
    shortcut: jest.fn(),
    action: jest.fn(),
    view: jest.fn(),
    message: jest.fn(),
  } as unknown as App
  registerPrTrackingHandlers(app, async () => false)
  if (!handler) throw new Error("reaction_added handler was not registered")
  return handler
}

describe("reaction_added", () => {
  // An empty history makes the handler stop right after the lookup, so reaching
  // `conversations.history` is the observable sign that the reaction was accepted.
  const history = jest.fn()
  const client = { conversations: { history } }

  beforeEach(() => history.mockReset().mockResolvedValue({ messages: [] }))

  function react(reaction: string) {
    return captureReactionHandler()({
      event: { reaction, user: "U1", item: { type: "message", channel: "C1", ts: "100.1" } },
      client,
    })
  }

  it("starts tracking on :mitten:", async () => {
    await react(REACTIONS.TRACK)
    expect(history).toHaveBeenCalledWith(expect.objectContaining({ channel: "C1", latest: "100.1" }))
  })

  it("ignores any reaction other than :mitten:", async () => {
    await react("eyes")
    expect(history).not.toHaveBeenCalled()
  })
})

describe("app.message — deletions", () => {
  type MessageHandler = (args: { message: Record<string, unknown>; client: unknown }) => Promise<void>

  function captureMessageHandler(): MessageHandler {
    let handler: MessageHandler | undefined
    const app = {
      event: jest.fn(),
      shortcut: jest.fn(),
      action: jest.fn(),
      view: jest.fn(),
      message: (fn: MessageHandler) => {
        handler = fn
      },
    } as unknown as App
    registerPrTrackingHandlers(app, async () => false)
    if (!handler) throw new Error("message handler was not registered")
    return handler
  }

  beforeEach(() => mockOnMessageDeleted.mockReset())

  it("handles a message deleted outright", async () => {
    await captureMessageHandler()({
      message: { type: "message", subtype: "message_deleted", channel: "C1", ts: "300.3", deleted_ts: "100.1" },
      client: {},
    })
    expect(mockOnMessageDeleted).toHaveBeenCalledWith("C1", "100.1")
  })

  it("treats a message left as a deleted placeholder over its replies the same way", async () => {
    await captureMessageHandler()({
      message: {
        type: "message",
        subtype: "message_changed",
        channel: "C1",
        ts: "300.3",
        message: { type: "message", subtype: "tombstone", ts: "100.1", text: "This message was deleted." },
      },
      client: {},
    })
    expect(mockOnMessageDeleted).toHaveBeenCalledWith("C1", "100.1")
  })

  it("ignores an ordinary edit", async () => {
    await captureMessageHandler()({
      message: { type: "message", subtype: "message_changed", channel: "C1", ts: "300.3", message: { ts: "100.1" } },
      client: {},
    })
    expect(mockOnMessageDeleted).not.toHaveBeenCalled()
  })
})

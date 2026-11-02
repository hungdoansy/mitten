const mockSender = { postEphemeral: jest.fn(), post: jest.fn(), delete: jest.fn(), publishHome: jest.fn() }
jest.mock("@/services/slack/sender", () => ({ slackSender: mockSender }))
const mockIsPaused = jest.fn()
jest.mock("@/services/pause", () => ({ pauseService: { isPaused: () => mockIsPaused() } }))
jest.mock("@/utils/logger", () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }))

import type { AnyMiddlewareArgs, Middleware } from "@slack/bolt"

import { PAUSED_TEXT } from "@/constants"
import { pauseGate } from "@/services/slack/pause-gate"

const postEphemeral = mockSender.postEphemeral.mockResolvedValue(undefined)

async function run(body: Record<string, unknown>, withAck = true) {
  const next = jest.fn()
  const ack = jest.fn()
  const args = { body, next, ...(withAck ? { ack } : {}) }
  await (pauseGate as Middleware<AnyMiddlewareArgs>)(args as never)
  return { next, ack }
}

beforeEach(() => {
  mockIsPaused.mockReset().mockResolvedValue(true)
  postEphemeral.mockClear()
})

describe("pauseGate", () => {
  it("lets everything through while running", async () => {
    mockIsPaused.mockResolvedValue(false)
    expect((await run({ command: "/mitten" })).next).toHaveBeenCalled()
  })

  it("answers a slash command with the paused text and runs nothing", async () => {
    const { next, ack } = await run({ command: "/mitten", text: "status" })
    expect(ack).toHaveBeenCalledWith({ response_type: "ephemeral", text: PAUSED_TEXT })
    expect(next).not.toHaveBeenCalled()
  })

  it("acks a message shortcut and says why nothing happened", async () => {
    const { next, ack } = await run({ type: "message_action", channel: { id: "C1" }, user: { id: "U1" } })
    expect(ack).toHaveBeenCalled()
    expect(postEphemeral).toHaveBeenCalledWith({ channel: "C1", user: "U1", text: PAUSED_TEXT })
    expect(next).not.toHaveBeenCalled()
  })

  it.each(["message", "app_mention", "reaction_added"])("drops a %s event", async (type) => {
    expect((await run({ type: "event_callback", event: { type } }, false)).next).not.toHaveBeenCalled()
  })

  it("still renders the home tab, where the paused banner shows", async () => {
    expect((await run({ type: "event_callback", event: { type: "app_home_opened" } }, false)).next).toHaveBeenCalled()
  })

  it("still records channels mitten joins, leaves or sees shared, so a pause loses none of them", async () => {
    for (const type of ["member_joined_channel", "member_left_channel", "channel_shared", "channel_unshared"]) {
      expect((await run({ type: "event_callback", event: { type } }, false)).next).toHaveBeenCalled()
    }
  })

  it("still lets App Home's buttons work", async () => {
    expect((await run({ type: "block_actions" })).next).toHaveBeenCalled()
  })
})

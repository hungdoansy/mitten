import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"

// Every Slack write goes through `slackSender` (services/slack/sender.ts), so the client's retry
// settings apply everywhere and a channel post cannot skip the outbox's pacing by accident. A
// direct `client.chat.postMessage` type-checks fine anywhere; this scan is what stops it.

const SRC_ROOT = path.resolve(__dirname, "../../..")
const SENDER = path.resolve(__dirname, "../sender.ts")

/** A Web API call that writes to Slack: posts, deletes, reactions, views and opening a DM. */
export const WRITE_CALL = /\.(chat\.[a-zA-Z]+|reactions\.(?:add|remove)|views\.[a-zA-Z]+|conversations\.open)\(/g

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === "__tests__" ? [] : sourceFiles(full)
    return entry.name.endsWith(".ts") ? [full] : []
  })
}

describe("Slack sender fence", () => {
  it("lets only the sender write to Slack", () => {
    const violations = sourceFiles(SRC_ROOT)
      .filter((file) => file !== SENDER)
      .flatMap((file) =>
        [...readFileSync(file, "utf8").matchAll(WRITE_CALL)].map((m) => `${path.relative(SRC_ROOT, file)}: ${m[1]}`)
      )
    expect(violations).toEqual([])
  })

  it("scans the sender itself, so the pattern still matches real calls", () => {
    const calls = [...readFileSync(SENDER, "utf8").matchAll(WRITE_CALL)].map((m) => m[1])
    expect(calls).toEqual(
      expect.arrayContaining([
        "chat.postMessage",
        "chat.postEphemeral",
        "chat.delete",
        "reactions.add",
        "views.publish",
        "conversations.open",
      ])
    )
  })

  it.each([
    ["client.chat.postMessage({", true],
    ["args.client.chat.postEphemeral({", true],
    ["client.views.publish({", true],
    ["client.reactions.remove({", true],
    ["client.conversations.open({", true],
    ["client.conversations.info({", false],
    ["client.conversations.history({", false],
    ["client.users.info({", false],
  ])("treats %s as a write: %s", (code, isWrite) => {
    expect([...code.matchAll(WRITE_CALL)].length > 0).toBe(isWrite)
  })
})

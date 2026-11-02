import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"

import { COMMANDS, SHORTCUTS } from "@/constants"

// The manifest is pasted into Slack by hand, so nothing at runtime notices when it falls
// behind the code: a missing scope surfaces as `missing_scope` on the first real call, and a
// missing event as silence. These checks read the code and fail at test time instead.

const REPO_ROOT = path.resolve(__dirname, "../../../../../..")
const SRC_ROOT = path.resolve(__dirname, "../../..")
const manifest = readFileSync(path.join(REPO_ROOT, "slack-app-manifest.yml"), "utf8")

/** Bot-token scope per Web API method, from each method's page on docs.slack.dev. */
const METHOD_SCOPES: Record<string, string[]> = {
  "auth.test": [],
  "bots.info": ["users:read"],
  "chat.delete": ["chat:write"],
  "chat.postEphemeral": ["chat:write"],
  "chat.postMessage": ["chat:write"],
  "conversations.history": ["channels:history", "groups:history"],
  "conversations.info": ["channels:read", "groups:read"],
  "conversations.open": ["im:write"],
  "reactions.add": ["reactions:write"],
  "reactions.remove": ["reactions:write"],
  // The link flow reads the linking user's team; no email is read or stored.
  "users.info": ["users:read"],
  // The boot sync lists the public and private channels mitten is in.
  "users.conversations": ["channels:read", "groups:read"],
  "views.publish": [],
}

/** Scope each subscribed bot event needs. */
const EVENT_SCOPES: Record<string, string[]> = {
  app_home_opened: [],
  app_mention: ["app_mentions:read"],
  "message.channels": ["channels:history"],
  "message.groups": ["groups:history"],
  reaction_added: ["reactions:read"],
  // Membership and Slack Connect sharing: public channels need channels:read, private ones groups:read.
  member_joined_channel: ["channels:read", "groups:read"],
  member_left_channel: ["channels:read", "groups:read"],
  channel_shared: ["channels:read", "groups:read"],
  channel_unshared: ["channels:read", "groups:read"],
}

/** The YAML list under `key:` — the manifest is flat enough that a parser is not worth a dependency. */
function listUnder(key: string): string[] {
  const lines = manifest.split("\n")
  const start = lines.findIndex((line) => line.trim() === `${key}:`)
  if (start === -1) throw new Error(`manifest has no ${key}: list`)
  const items: string[] = []
  for (const line of lines.slice(start + 1)) {
    const item = /^\s*-\s+(\S+)\s*$/.exec(line)?.[1]
    if (!item) break
    items.push(item)
  }
  return items
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(full)
    return entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts") ? [full] : []
  })
}

const source = sourceFiles(SRC_ROOT)
  .map((file) => readFileSync(file, "utf8"))
  .join("\n")

const scopes = listUnder("bot")
const events = listUnder("bot_events")

describe("slack-app-manifest.yml", () => {
  it("grants a scope for every Web API method the code calls", () => {
    const calls = [...source.matchAll(/\.(auth|bots|chat|conversations|reactions|users|views)\.([a-zA-Z]+)\(/g)]
    const methods = [...new Set(calls.map((m) => `${m[1]}.${m[2]}`))].sort()
    expect(methods.length).toBeGreaterThan(0)

    // An unmapped method is a new call: look up its scope, add it here and to the manifest.
    expect(methods.filter((method) => !(method in METHOD_SCOPES))).toEqual([])
    const needed = [...new Set(methods.flatMap((method) => METHOD_SCOPES[method] ?? []))]
    expect(needed.filter((scope) => !scopes.includes(scope))).toEqual([])
  })

  it("subscribes to every event the code registers, with its scope", () => {
    const registered = [...source.matchAll(/app\.event\("([a-z_]+)"/g)].flatMap((m) => (m[1] ? [m[1]] : []))
    // `app.message` receives the channel and private-channel message events.
    if (/app\.message\(/.test(source)) registered.push("message.channels", "message.groups")

    expect(registered.filter((event) => !events.includes(event))).toEqual([])
    const needed = events.flatMap((event) => EVENT_SCOPES[event] ?? [`unmapped event ${event}`])
    expect(needed.filter((scope) => !scopes.includes(scope))).toEqual([])
  })

  it("declares the slash command and both shortcuts with the ids the handlers use", () => {
    expect(manifest).toContain(`- command: ${COMMANDS.MITTEN}\n`)
    expect(scopes).toContain("commands")
    for (const callbackId of Object.values(SHORTCUTS)) {
      expect(manifest).toContain(`callback_id: ${callbackId}\n`)
    }
  })
})

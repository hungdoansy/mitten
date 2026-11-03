import { z } from "zod"

import { TOOLS, toolsFor } from "@/tools"

const byName = (name: string) => {
  const tool = TOOLS.find((candidate) => candidate.name === name)
  if (!tool) throw new Error(`no tool ${name}`)
  return tool
}

/** What the MCP SDK does before calling a tool: parse the arguments against its input. */
const requestFor = (name: string, args: Record<string, unknown>) => {
  const tool = byName(name)
  return tool.request(z.object(tool.input).parse(args))
}

describe("tools", () => {
  it("have unique snake_case names", () => {
    const names = TOOLS.map((tool) => tool.name)
    expect(new Set(names).size).toBe(names.length)
    for (const name of names) expect(name).toMatch(/^[a-z]+(_[a-z]+)*$/)
  })

  it("offer only reads unless writes are on", () => {
    expect(toolsFor(false).every((tool) => !tool.writes)).toBe(true)
    expect(toolsFor(true)).toHaveLength(TOOLS.length)
  })

  it("never send a write as a GET, or a read as a POST", () => {
    // The smallest valid arguments for each tool that requires some.
    const required: Record<string, Record<string, unknown>> = {
      get_tracking: { id: 1 },
      get_user: { id: "U0123ABCD" },
      stop_trackings: { ids: [1] },
      set_channel: { channelId: "C0123ABCD", enabled: true },
      set_user_tracking: { slackUserId: "U0123ABCD", mayTrack: null },
      retry_failed: { queue: "webhooks" },
    }
    for (const tool of TOOLS) {
      expect(requestFor(tool.name, required[tool.name] ?? {}).method).toBe(tool.writes ? "POST" : "GET")
    }
  })

  it("map list filters to the query the bot parses", () => {
    expect(requestFor("list_trackings", { status: "TRACKING", provider: "GITLAB", quiet: true, stale: false })).toEqual(
      {
        method: "GET",
        path: "/trackings",
        query: { status: "TRACKING", provider: "GITLAB", quiet: "1", stale: undefined },
      }
    )
    expect(requestFor("list_users", { kind: "GUEST", refused: true }).query).toEqual({
      kind: "GUEST",
      refused: "1",
    })
  })

  it("refuse values the bot would ignore", () => {
    expect(() => requestFor("list_trackings", { status: "tracking" })).toThrow()
    expect(() => requestFor("set_channel", { channelId: "general", enabled: true })).toThrow()
    expect(() => requestFor("list_trackings", { size: 30 })).toThrow()
  })

  it("send writes to their routes with their bodies", () => {
    expect(requestFor("stop_trackings", { ids: [3, 4] })).toEqual({
      method: "POST",
      path: "/trackings/stop",
      body: { ids: [3, 4] },
    })
    expect(requestFor("set_user_tracking", { slackUserId: "U0123ABCD", mayTrack: null })).toEqual({
      method: "POST",
      path: "/users/U0123ABCD/tracking",
      body: { mayTrack: null },
    })
    expect(requestFor("set_channel", { channelId: "C0123ABCD", enabled: false })).toEqual({
      method: "POST",
      path: "/channels/C0123ABCD",
      body: { enabled: false },
    })
  })
})

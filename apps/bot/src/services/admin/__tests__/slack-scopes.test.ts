import fs from "node:fs"
import path from "node:path"

import { fetchScopeReport, missingScopes, parseScopeHeader, REQUIRED_SCOPES } from "@/services/admin/slack-scopes"

const ALL = [...REQUIRED_SCOPES]

const response = (init: { ok?: boolean; error?: string; scopes?: string | null }) =>
  ({
    headers: { get: (name: string) => (name === "x-oauth-scopes" ? (init.scopes ?? null) : null) },
    json: async () => ({ ok: init.ok ?? true, error: init.error }),
  }) as unknown as Response

describe("REQUIRED_SCOPES", () => {
  it("matches the bot scopes slack-app-manifest.yml declares", () => {
    const manifest = fs.readFileSync(path.resolve(__dirname, "../../../../../../slack-app-manifest.yml"), "utf8")
    const block = /^    bot:\n((?:      - .+\n)+)/m.exec(manifest)?.[1] ?? ""
    const declared = block
      .split("\n")
      .map((line) => line.replace(/^\s*- /, "").trim())
      .filter(Boolean)

    expect(declared.length).toBeGreaterThan(0)
    expect([...REQUIRED_SCOPES].sort()).toEqual(declared.sort())
  })
})

describe("missingScopes", () => {
  it("reports nothing missing when every required scope is granted", () => {
    expect(missingScopes(ALL)).toEqual([])
  })

  it("names a scope the workspace did not grant", () => {
    expect(missingScopes(ALL.filter((s) => s !== "reactions:write"))).toEqual(["reactions:write"])
  })

  it("reports every required scope when nothing is granted", () => {
    // The empty case must not read as "fully configured".
    expect(missingScopes([])).toEqual(ALL)
  })

  it("ignores extra scopes the workspace granted beyond the required set", () => {
    expect(missingScopes([...ALL, "files:read", "team:read"])).toEqual([])
  })
})

describe("parseScopeHeader", () => {
  it("splits Slack's comma-separated header and trims", () => {
    expect(parseScopeHeader("chat:write, users:read ,channels:read")).toEqual([
      "chat:write",
      "users:read",
      "channels:read",
    ])
  })

  it("returns an empty list for an absent header rather than throwing", () => {
    expect(parseScopeHeader(null)).toEqual([])
  })

  it("drops empty segments from a trailing comma", () => {
    expect(parseScopeHeader("chat:write,,")).toEqual(["chat:write"])
  })
})

describe("fetchScopeReport", () => {
  it("reports the missing scopes for a partially-granted token", async () => {
    const stub = jest.fn().mockResolvedValue(response({ scopes: "chat:write,users:read" }))
    const report = await fetchScopeReport(stub as unknown as typeof fetch)
    expect(report).toMatchObject({ ok: true })
    if (report.ok) expect(report.missing).toContain("reactions:write")
  })

  it("reports nothing missing for a fully-granted token", async () => {
    const stub = jest.fn().mockResolvedValue(response({ scopes: ALL.join(",") }))
    const report = await fetchScopeReport(stub as unknown as typeof fetch)
    if (report.ok) expect(report.missing).toEqual([])
    else throw new Error("expected ok")
  })

  it("degrades to an error rather than throwing when Slack refuses", async () => {
    // The page this panel sits on must survive a Slack outage.
    const stub = jest.fn().mockResolvedValue(response({ ok: false, error: "invalid_auth" }))
    expect(await fetchScopeReport(stub as unknown as typeof fetch)).toEqual({ ok: false, error: "invalid_auth" })
  })

  it("degrades to an error rather than throwing when the request itself fails", async () => {
    const stub = jest.fn().mockRejectedValue(new Error("ECONNREFUSED"))
    expect(await fetchScopeReport(stub as unknown as typeof fetch)).toEqual({ ok: false, error: "ECONNREFUSED" })
  })
})

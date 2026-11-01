import { MAX_QUERY_LENGTH, parsePrQuery, parseQuery } from "@/search"

describe("parsePrQuery", () => {
  it("reads a GitHub pull request URL as that PR, lowercasing the repository", () => {
    expect(parsePrQuery("https://github.com/Acme/API/pull/12")).toEqual({
      kind: "pr",
      repoPath: "acme/api",
      number: 12,
    })
    expect(parsePrQuery("https://github.com/acme/api/pull/12/files")).toEqual({
      kind: "pr",
      repoPath: "acme/api",
      number: 12,
    })
  })

  it("reads a GitLab merge request URL, nested groups included", () => {
    expect(parsePrQuery("https://gitlab.example.com/g/sub/proj/-/merge_requests/7")).toEqual({
      kind: "pr",
      repoPath: "g/sub/proj",
      number: 7,
    })
  })

  it("reads owner/repo#N and group/project!N", () => {
    expect(parsePrQuery("acme/api#4")).toEqual({ kind: "pr", repoPath: "acme/api", number: 4 })
    expect(parsePrQuery("g/p!4")).toEqual({ kind: "pr", repoPath: "g/p", number: 4 })
  })

  it("reads a bare number, with or without # or !", () => {
    expect(parsePrQuery("16")).toEqual({ kind: "number", number: 16 })
    expect(parsePrQuery(" #16 ")).toEqual({ kind: "number", number: 16 })
    expect(parsePrQuery("!16")).toEqual({ kind: "number", number: 16 })
  })

  it("falls back to text for a number the database column cannot hold", () => {
    expect(parsePrQuery("99999999999")).toEqual({ kind: "text", text: "99999999999" })
    expect(parsePrQuery("0")).toEqual({ kind: "text", text: "0" })
  })

  it("keeps anything else as text, case intact", () => {
    expect(parsePrQuery("#Frontend")).toEqual({ kind: "text", text: "#Frontend" })
    expect(parsePrQuery("acme")).toEqual({ kind: "text", text: "acme" })
  })

  it("is null for nothing, and caps a runaway paste", () => {
    expect(parsePrQuery(undefined)).toBeNull()
    expect(parsePrQuery("   ")).toBeNull()
    expect(parsePrQuery(["a", "b"])).toBeNull()
    expect(parsePrQuery("x".repeat(500))).toEqual({ kind: "text", text: "x".repeat(MAX_QUERY_LENGTH) })
  })
})

describe("parseQuery", () => {
  it("trims, and is null when empty", () => {
    expect(parseQuery("  alice ")).toBe("alice")
    expect(parseQuery("")).toBeNull()
    expect(parseQuery(undefined)).toBeNull()
  })
})

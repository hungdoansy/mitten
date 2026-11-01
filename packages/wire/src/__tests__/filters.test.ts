import {
  TRACKING_STATUSES,
  parseChannelFilter,
  parseFlag,
  parseProviderFilter,
  parseStatusFilter,
  safeExternalUrl,
} from "@/filters"

describe("safeExternalUrl", () => {
  it("passes through the PR URLs the bot actually stores", () => {
    expect(safeExternalUrl("https://github.com/acme/app/pull/1")).toBe("https://github.com/acme/app/pull/1")
    expect(safeExternalUrl("https://gitlab.com/acme/sub/app/-/merge_requests/1")).toBe(
      "https://gitlab.com/acme/sub/app/-/merge_requests/1"
    )
  })

  it("allows http as well as https", () => {
    expect(safeExternalUrl("http://example.com")).toBe("http://example.com")
  })

  it.each([
    ["javascript:alert(1)"],
    ["JaVaScRiPt:alert(1)"],
    ["data:text/html,<script>alert(1)</script>"],
    ["vbscript:msgbox(1)"],
    ["file:///etc/passwd"],
  ])("refuses %s", (raw) => {
    expect(safeExternalUrl(raw)).toBeNull()
  })

  it("refuses a value that is not a URL", () => {
    expect(safeExternalUrl("/relative/path")).toBeNull()
    expect(safeExternalUrl("not a url")).toBeNull()
  })

  it("refuses empty and absent values", () => {
    expect(safeExternalUrl("")).toBeNull()
    expect(safeExternalUrl(null)).toBeNull()
    expect(safeExternalUrl(undefined)).toBeNull()
  })
})

describe("parseStatusFilter", () => {
  it.each(TRACKING_STATUSES)("accepts %s", (status) => {
    expect(parseStatusFilter(status)).toBe(status)
  })

  it("accepts a lowercase value from the query string", () => {
    expect(parseStatusFilter("tracking")).toBe("TRACKING")
  })

  it("rejects a value that is not a status", () => {
    expect(parseStatusFilter("MERGED")).toBeNull()
  })

  it("rejects a repeated query parameter rather than picking one", () => {
    expect(parseStatusFilter(["TRACKING", "PAUSED"])).toBeNull()
  })

  it("rejects an absent parameter", () => {
    expect(parseStatusFilter(undefined)).toBeNull()
  })
})

describe("parseProviderFilter", () => {
  it("accepts the two providers and nothing else", () => {
    expect(parseProviderFilter("GITHUB")).toBe("GITHUB")
    expect(parseProviderFilter("GITLAB")).toBe("GITLAB")
    expect(parseProviderFilter("github")).toBeNull()
    expect(parseProviderFilter(undefined)).toBeNull()
  })
})

describe("parseChannelFilter", () => {
  it("accepts a channel id and nothing else", () => {
    expect(parseChannelFilter("C0123ABC")).toBe("C0123ABC")
    expect(parseChannelFilter("c0123abc")).toBeNull()
    expect(parseChannelFilter("C1; drop")).toBeNull()
    expect(parseChannelFilter(["C1"])).toBeNull()
  })
})

describe("parseFlag", () => {
  it("is on for 1 and true only", () => {
    expect(parseFlag("1")).toBe(true)
    expect(parseFlag("true")).toBe(true)
    expect(parseFlag("yes")).toBe(false)
    expect(parseFlag(undefined)).toBe(false)
  })
})

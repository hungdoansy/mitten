import { gitProfileUrl, prLabel, providerLabel, timeAgo, versionLabel } from "../format"

describe("timeAgo", () => {
  const now = Date.UTC(2026, 10, 1, 12)
  const ago = (ms: number) => timeAgo(now - ms, now)

  it("reads the gap in the largest whole unit", () => {
    expect(ago(10_000)).toBe("just now")
    expect(ago(5 * 60_000)).toBe("5m ago")
    expect(ago(3 * 3_600_000)).toBe("3h ago")
    expect(ago(2 * 86_400_000)).toBe("2d ago")
  })

  it("falls back to the date past a month", () => {
    expect(ago(40 * 86_400_000)).toMatch(/2026/)
  })

  it("never reads a future time as negative", () => {
    expect(ago(-60_000)).toBe("just now")
  })
})

describe("prLabel", () => {
  it("joins GitHub with # and GitLab with !", () => {
    expect(prLabel({ provider: "GITHUB", repoPath: "acme/api", number: 4 })).toBe("acme/api#4")
    expect(prLabel({ provider: "GITLAB", repoPath: "g/p", number: 4 })).toBe("g/p!4")
  })
})

describe("providerLabel", () => {
  it("names a provider however the bot writes it", () => {
    expect(providerLabel("gitlab")).toBe("GitLab")
    expect(providerLabel("GITHUB")).toBe("GitHub")
  })

  it("shows an unknown provider as it came, not as another host", () => {
    expect(providerLabel("bitbucket")).toBe("bitbucket")
  })
})

describe("versionLabel", () => {
  it("shows a release as a v-tag and a source run as such", () => {
    expect(versionLabel("1.2.3")).toBe("v1.2.3")
    expect(versionLabel("v1.2.3")).toBe("v1.2.3")
    expect(versionLabel("dev")).toBe("from source")
  })
})

describe("gitProfileUrl", () => {
  it("points at the account on its own host, a self-hosted GitLab included", () => {
    expect(gitProfileUrl("github.com", "hungdoansy")).toBe("https://github.com/hungdoansy")
    expect(gitProfileUrl("gitlab.acme.dev", "ana.b")).toBe("https://gitlab.acme.dev/ana.b")
  })

  it("keeps a username from reaching another path", () => {
    expect(gitProfileUrl("github.com", "../settings")).toBe("https://github.com/..%2Fsettings")
  })
})

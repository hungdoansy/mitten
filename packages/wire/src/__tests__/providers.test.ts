import {
  PROVIDERS,
  PROVIDER_COLUMNS,
  PROVIDER_KINDS,
  parseProvider,
  providerColumn,
  providerKind,
  providerName,
} from "@/providers"

describe("the provider table", () => {
  it("maps every kind to its column and back", () => {
    for (const kind of PROVIDER_KINDS) {
      expect(providerKind(providerColumn(kind))).toBe(kind)
    }
  })

  it("lists one distinct column per kind", () => {
    expect(new Set(PROVIDER_COLUMNS).size).toBe(PROVIDER_KINDS.length)
  })

  it("names each provider and gives each a noun and a shorthand", () => {
    expect(providerName("github")).toBe("GitHub")
    expect(providerName("gitlab")).toBe("GitLab")
    expect(PROVIDERS.github).toMatchObject({ noun: "PR", refSeparator: "#" })
    expect(PROVIDERS.gitlab).toMatchObject({ noun: "MR", refSeparator: "!" })
  })
})

describe("parseProvider", () => {
  it("reads a provider in any case", () => {
    expect(parseProvider("GitLab")).toBe("gitlab")
    expect(parseProvider("GITHUB")).toBe("github")
  })

  it("answers undefined for anything else", () => {
    expect(parseProvider("bitbucket")).toBeUndefined()
    expect(parseProvider("")).toBeUndefined()
    expect(parseProvider(undefined)).toBeUndefined()
  })
})

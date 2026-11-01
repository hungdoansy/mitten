import { createRegistry } from "@/providers/registry"
import type { PrRef, ProviderAdapter, ProviderKind } from "@/providers/types"

/** A fake adapter that "matches" the canonical URLs it is told to find, in text order. */
function fakeAdapter(kind: ProviderKind, host: string, pattern: RegExp): ProviderAdapter {
  return {
    kind,
    host,
    matchUrls(text) {
      return [...text.matchAll(pattern)].map(
        (m): PrRef => ({
          kind,
          host,
          repoPath: m[1]!.toLowerCase(),
          number: Number(m[2]),
          url: m[0],
        })
      )
    },
    verifyWebhook: () => true,
    parseHeaders: [],
    parseWebhook: () => ({ deliveryId: "", providerEventId: "", events: [] }),
    getPr: async () => null,
  }
}

const github = fakeAdapter("github", "github.com", /https:\/\/github\.com\/([\w-]+\/[\w-]+)\/pull\/(\d+)/gi)
const gitlab = fakeAdapter("gitlab", "gitlab.com", /https:\/\/gitlab\.com\/([\w/-]+?)\/-\/merge_requests\/(\d+)/gi)

describe("registry", () => {
  const registry = createRegistry(() => [github, gitlab])

  it("orders links from different adapters by where they appear", () => {
    const text =
      "see https://gitlab.com/plat/api/-/merge_requests/3 then https://github.com/acme/web/pull/7 and https://gitlab.com/plat/api/-/merge_requests/4"
    expect(registry.matchAll(text).map((ref) => `${ref.kind}:${ref.number}`)).toEqual([
      "gitlab:3",
      "github:7",
      "gitlab:4",
    ])
  })

  it("keeps the first of two spellings of one PR", () => {
    const text = "https://github.com/Acme/Web/pull/7 and again https://github.com/acme/web/pull/7/files"
    const refs = registry.matchAll(text)
    expect(refs).toHaveLength(1)
    expect(refs[0]?.url).toBe("https://github.com/Acme/Web/pull/7")
  })

  it("does not merge the same number on different repos or providers", () => {
    const text =
      "https://github.com/acme/web/pull/7 https://github.com/acme/api/pull/7 https://gitlab.com/acme/web/-/merge_requests/7"
    expect(registry.matchAll(text)).toHaveLength(3)
  })

  it("looks adapters up by kind and by host, case-insensitively for hosts", () => {
    expect(registry.adapterFor("gitlab")).toBe(gitlab)
    expect(registry.adapterForHost("GitHub.com")).toBe(github)
    expect(registry.adapterForHost("gitlab.acme.io")).toBeUndefined()
  })

  it("builds adapters once, on first use", () => {
    const load = jest.fn(() => [github])
    const lazy = createRegistry(load)
    expect(load).not.toHaveBeenCalled()
    lazy.enabledAdapters()
    lazy.adapterFor("github")
    expect(load).toHaveBeenCalledTimes(1)
  })
})

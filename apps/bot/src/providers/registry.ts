import { config } from "@/config"
import type { ProvidersConfig } from "@/config/providers"
import { createGithubAdapter } from "@/providers/github/adapter"
import { createGitlabAdapter } from "@/providers/gitlab/adapter"
import { type PrRef, type ProviderAdapter, type ProviderKind, refKey } from "@/providers/types"

/**
 * The one way the core reaches a git host. Built from the enabled providers in config, so a
 * provider whose env is unset has no adapter and every lookup for it answers "not here".
 */
export interface Registry {
  enabledAdapters(): ProviderAdapter[]
  adapterFor(kind: ProviderKind): ProviderAdapter | undefined
  adapterForHost(host: string): ProviderAdapter | undefined
  /** Every PR/MR link in a Slack message, across adapters, deduplicated, in order of appearance. */
  matchAll(text: string): PrRef[]
}

/** Pure over the adapter list, so tests can drive it with fakes. `load` runs once, on first use. */
export function createRegistry(load: () => ProviderAdapter[]): Registry {
  let adapters: ProviderAdapter[] | undefined
  const all = () => (adapters ??= load())

  return {
    enabledAdapters: () => [...all()],
    adapterFor: (kind) => all().find((adapter) => adapter.kind === kind),
    adapterForHost: (host) => all().find((adapter) => adapter.host === host.toLowerCase()),
    matchAll(text) {
      const lowered = text.toLowerCase()
      // Each adapter reports its own links in order; across adapters, order by where the
      // canonical URL first appears. A pasted link may carry a suffix (`/files`) but always
      // contains the canonical form; one that cannot be located sorts last, keeping its order.
      const position = (ref: PrRef) => {
        const at = lowered.indexOf(ref.url.toLowerCase())
        return at === -1 ? Number.MAX_SAFE_INTEGER : at
      }
      const seen = new Set<string>()
      return all()
        .flatMap((adapter) => adapter.matchUrls(text))
        .map((ref, index) => ({ ref, index, at: position(ref) }))
        .sort((a, b) => a.at - b.at || a.index - b.index)
        .map(({ ref }) => ref)
        .filter((ref) => {
          const key = refKey(ref)
          if (seen.has(key)) return false
          seen.add(key)
          return true
        })
    },
  }
}

type AdapterFactory = (providers: ProvidersConfig) => ProviderAdapter | undefined

/** Adapters register here as they land; each returns undefined when its provider is off. */
const factories: AdapterFactory[] = [
  (providers) => (providers.github ? createGithubAdapter(providers.github) : undefined),
  (providers) => (providers.gitlab ? createGitlabAdapter(providers.gitlab) : undefined),
]

const registry = createRegistry(() =>
  factories.flatMap((factory) => {
    const adapter = factory(config.providers)
    return adapter ? [adapter] : []
  })
)

export const enabledAdapters = registry.enabledAdapters
export const adapterFor = registry.adapterFor
export const adapterForHost = registry.adapterForHost
export const matchAll = registry.matchAll

/**
 * Every git host mitten knows, in one table the bot, the console and the MCP server all read. A new
 * provider starts with a row here: see "Add a provider" in `.claude/rules/providers.md`.
 */

interface ProviderFacts {
  /** Its value in the `Provider` enum of `packages/db/prisma/schema.prisma`, restated so this package needs no Prisma. */
  column: string
  /** How it is named to people. */
  name: string
  /** What the host calls the thing being reviewed. */
  noun: string
  /** What goes between repository and number in the host's shorthand: `acme/api#12`, `group/project!12`. */
  refSeparator: string
}

export const PROVIDERS = {
  github: { column: "GITHUB", name: "GitHub", noun: "PR", refSeparator: "#" },
  gitlab: { column: "GITLAB", name: "GitLab", noun: "MR", refSeparator: "!" },
} as const satisfies Record<string, ProviderFacts>

export type ProviderKind = keyof typeof PROVIDERS

/** A provider as the database and the `/admin` API write it. */
export type Provider = (typeof PROVIDERS)[ProviderKind]["column"]

export const PROVIDER_KINDS = Object.keys(PROVIDERS) as ProviderKind[]

/** Typed as non-empty so `z.enum` takes it. */
export const PROVIDER_COLUMNS = PROVIDER_KINDS.map((kind) => PROVIDERS[kind].column) as [Provider, ...Provider[]]

const KIND_BY_COLUMN = Object.fromEntries(PROVIDER_KINDS.map((kind) => [PROVIDERS[kind].column, kind])) as Record<
  Provider,
  ProviderKind
>

export function providerColumn(kind: ProviderKind): Provider {
  return PROVIDERS[kind].column
}

export function providerKind(column: Provider): ProviderKind {
  return KIND_BY_COLUMN[column]
}

/** "GitHub", "GitLab": how a provider is named to people. */
export function providerName(kind: ProviderKind): string {
  return PROVIDERS[kind].name
}

/** Parse a provider named by a person (`link GitLab`), or undefined for anything else. */
export function parseProvider(text: string | undefined): ProviderKind | undefined {
  const lowered = text?.toLowerCase()
  return PROVIDER_KINDS.find((kind) => kind === lowered)
}

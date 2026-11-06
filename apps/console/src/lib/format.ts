import {
  PROVIDERS,
  type Provider,
  QUIET_AFTER_DAYS,
  VN_TIME_ZONE,
  parseProvider,
  providerKind,
  providerName,
} from "@mitten/wire"

export { QUIET_AFTER_DAYS, VN_TIME_ZONE }

/** A date as admins read it everywhere in the console: `1 Nov 2026, 14:05`, in Vietnam time. */
export function formatDateTime(at: Date | number): string {
  return new Date(at).toLocaleString("en-GB", { timeZone: VN_TIME_ZONE, dateStyle: "medium", timeStyle: "short" })
}

/** `just now`, `5m ago`, `3h ago`, `2d ago`; past a month, the date itself. */
export function timeAgo(at: Date | number, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - new Date(at).getTime()) / 1000))
  if (seconds < 45) return "just now"
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.round(hours / 24)
  if (days <= 30) return `${days}d ago`
  return formatDateTime(at)
}

/** GitHub writes `owner/repo#12`, GitLab `group/project!12` — the same split the bot's `refLabel` makes. */
export function prLabel(row: { provider: Provider; repoPath: string; number: number }): string {
  return `${row.repoPath}${PROVIDERS[providerKind(row.provider)].refSeparator}${row.number}`
}

/** A provider as the bot reports it (`gitlab`, `GITLAB`), named for people; anything else shows as it came. */
export function providerLabel(raw: string): string {
  const kind = parseProvider(raw)
  return kind ? providerName(kind) : raw
}

/** `1 item`, `3 items`. */
/** A git account's profile page on its host, e.g. `https://github.com/octocat`. */
export function gitProfileUrl(host: string, username: string): string {
  return `https://${host}/${encodeURIComponent(username)}`
}

export function plural(count: number, noun: string, many = `${noun}s`): string {
  return `${count} ${count === 1 ? noun : many}`
}

/** `v1.2.3` for a release, `from source` for a bot run with `pnpm dev`. */
export function versionLabel(version: string): string {
  return version === "dev" ? "from source" : `v${version.replace(/^v/, "")}`
}

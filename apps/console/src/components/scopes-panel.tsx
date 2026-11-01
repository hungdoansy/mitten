import type { ScopeReport } from "@mitten/wire"

import { InlineError } from "./states"
import { Badge } from "./ui"

/**
 * The workspace's installed Slack scopes against the set `slack-app-manifest.yml` declares.
 *
 * The bot asks Slack with its own token and reports what it found (`GET /admin/setup`); a Slack
 * outage costs this panel and not the checklist beside it.
 */
export function ScopesPanel({ report }: { report: ScopeReport }) {
  if (!report.ok) {
    return (
      <InlineError title="Slack scopes">Could not reach Slack to check installed scopes: {report.error}</InlineError>
    )
  }

  if (report.missing.length === 0) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted">
        <Badge tone="ok">All granted</Badge>
        The workspace holds all {report.granted.length} scopes the manifest asks for.
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="flex items-center gap-2 text-sm">
        <Badge tone="warn">{report.missing.length} missing</Badge>
        Update the app from <code className="font-mono text-xs">slack-app-manifest.yml</code>, then reinstall it to the
        workspace.
      </p>
      <ul className="flex flex-wrap gap-1.5">
        {report.missing.map((scope) => (
          <li key={scope} className="rounded-md bg-warn-soft px-2 py-0.5 font-mono text-xs text-warn">
            {scope}
          </li>
        ))}
      </ul>
    </div>
  )
}

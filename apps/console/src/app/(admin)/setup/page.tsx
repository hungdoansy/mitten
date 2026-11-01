import { headers } from "next/headers"

import type { ScopeReport, Setup } from "@mitten/wire"

import { CopyField } from "@/components/copy-button"
import { Icon } from "@/components/icons"
import { NotAuthorized } from "@/components/not-authorized"
import { ScopesPanel } from "@/components/scopes-panel"
import { Badge, Card, PageHeader } from "@/components/ui"
import { requireAdminPage } from "@/lib/auth/guards"
import { originFromHeaders } from "@/lib/auth/origin"
import { botGet } from "@/lib/bot-api"
import { config } from "@/lib/config"
import { formatDateTime, plural, timeAgo, versionLabel } from "@/lib/format"

export const metadata = { title: "Setup" }

export const dynamic = "force-dynamic"

const PROVIDER_NAMES: Record<string, string> = { github: "GitHub", gitlab: "GitLab" }

/**
 * Every provider mitten supports, with the env group that turns it on and its setup guide, so a
 * provider this deployment does not run still gets a card saying how to add it.
 */
const PROVIDERS = [
  {
    kind: "github",
    env: ["GITHUB_APP_ID", "GITHUB_PRIVATE_KEY", "GITHUB_WEBHOOK_SECRET"],
    guide: "docs/github-app-setup.md",
  },
  { kind: "gitlab", env: ["GITLAB_TOKEN", "GITLAB_WEBHOOK_SECRET"], guide: "docs/gitlab-setup.md" },
] as const

/**
 * Everything a host or the Slack app must be configured with, read from what the bot reports
 * about itself, plus a checklist of whether each piece is working.
 */
export default async function SetupPage() {
  const auth = await requireAdminPage()
  if (!auth.ok) return <NotAuthorized reason={auth.reason} />

  // Rendered even when the bot does not answer: this is the page that says why.
  const result = await botGet<Setup>(auth.session, "/setup")
  const status = result.ok ? result.data.bot : null
  const scopes: ScopeReport = result.ok ? result.data.scopes : { ok: false, error: "the bot did not answer" }
  const tracked = result.ok ? result.data.tracked : 0
  const webhooks = result.ok ? result.data.webhooks : []
  const consoleOrigin = originFromHeaders(await headers())
  const now = Date.now()

  const steps: { done: boolean; title: string; detail: string }[] = [
    {
      done: result.ok,
      title: "The console reaches the bot",
      detail: status
        ? `${versionLabel(status.version)}, up since ${formatDateTime(status.startedAt)}`
        : result.ok
          ? ""
          : result.error,
    },
    {
      done: scopes.ok && scopes.missing.length === 0,
      title: "The Slack app holds every scope",
      detail: scopes.ok
        ? scopes.missing.length
          ? `${plural(scopes.missing.length, "scope")} missing`
          : "All granted"
        : `Slack could not be asked: ${scopes.error}`,
    },
    ...(status?.providers ?? []).map((provider) => {
      const seen = webhooks.find((w) => w.provider === provider.kind)
      const failing = seen?.rejectedAt != null && (seen.acceptedAt ?? 0) < seen.rejectedAt
      return {
        done: Boolean(seen?.acceptedAt) && !failing,
        title: `${PROVIDER_NAMES[provider.kind] ?? provider.kind} webhooks arrive`,
        detail: failing
          ? "The last delivery failed its signature check: the secret on the host does not match."
          : seen?.acceptedAt
            ? `Last one ${timeAgo(seen.acceptedAt, now)}`
            : "None received yet. Add the webhook URL below on the host.",
      }
    }),
    {
      done: config.adminEmails.length > 0,
      title: "Console admins are set",
      detail: plural(config.adminEmails.length, "admin email"),
    },
    {
      done: tracked > 0,
      title: "Something is tracked",
      detail: tracked ? plural(tracked, "tracking") : "Post review <pr url> in a channel mitten is in.",
    },
  ]
  const done = steps.filter((s) => s.done).length

  return (
    <>
      <PageHeader
        title="Setup"
        description="What GitHub, GitLab and Slack must be configured with, and whether each piece is working."
      />

      <Card
        title="Checklist"
        description={`${done} of ${steps.length} done`}
        actions={
          <span className="h-1.5 w-32 overflow-hidden rounded-full bg-sunken">
            <span className="block h-full rounded-full bg-ok" style={{ width: `${(done / steps.length) * 100}%` }} />
          </span>
        }
        flush
      >
        <ol className="divide-y divide-line">
          {steps.map((step) => (
            <li key={step.title} className="flex items-start gap-3 px-5 py-3">
              <span
                className={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full ${
                  step.done ? "bg-ok-soft text-ok" : "border border-dashed border-line-strong text-faint"
                }`}
              >
                {step.done && <Icon name="check" className="size-3" />}
              </span>
              <span>
                <span className="block text-sm font-medium">{step.title}</span>
                <span className="block text-xs text-muted">{step.detail}</span>
              </span>
            </li>
          ))}
        </ol>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        {status ? (
          PROVIDERS.map((known) => {
            const provider = status.providers.find((p) => p.kind === known.kind)
            const name = PROVIDER_NAMES[known.kind]
            if (!provider) {
              return (
                <Card
                  key={known.kind}
                  title={name}
                  description="Not running on this deployment"
                  actions={<Badge tone="neutral">Not enabled</Badge>}
                >
                  <dl className="grid gap-4 text-sm">
                    <div>
                      <dt className="text-xs font-medium text-faint">To turn it on</dt>
                      <dd className="mt-1 text-muted">
                        Set{" "}
                        {known.env.map((variable, i) => (
                          <span key={variable}>
                            {i > 0 && (i === known.env.length - 1 ? " and " : ", ")}
                            <code className="font-mono text-xs text-fg">{variable}</code>
                          </span>
                        ))}{" "}
                        in the bot&rsquo;s environment and restart it. The steps are in{" "}
                        <code className="font-mono text-xs">{known.guide}</code>.
                      </dd>
                    </div>
                    <UrlField label="Webhook URL" hint={`Add it on ${name} once the bot runs ${name}.`}>
                      {`${status.baseUrl}/webhooks/${known.kind}`}
                    </UrlField>
                  </dl>
                </Card>
              )
            }
            return (
              <Card
                key={known.kind}
                title={name}
                description={provider.host}
                actions={<Badge tone="ok">Enabled</Badge>}
              >
                <dl className="grid gap-4 text-sm">
                  <UrlField
                    label="Webhook URL"
                    hint={known.kind === "github" ? "The GitHub App's webhook URL." : "The GitLab group webhook's URL."}
                  >
                    {provider.webhookUrl}
                  </UrlField>
                  {provider.oauthCallbackUrl ? (
                    <UrlField label="Account-linking callback" hint="The OAuth app's callback / redirect URI.">
                      {provider.oauthCallbackUrl}
                    </UrlField>
                  ) : (
                    <div>
                      <dt className="text-xs font-medium text-faint">Account linking</dt>
                      <dd className="mt-1 text-muted">Off: this provider&rsquo;s OAuth client is not configured.</dd>
                    </div>
                  )}
                </dl>
              </Card>
            )
          })
        ) : (
          <Card title="Providers" className="lg:col-span-2">
            <p className="text-sm text-muted">
              The bot did not answer, so which providers it runs is unknown. Once it does, their webhook and callback
              URLs appear here.
            </p>
          </Card>
        )}

        <Card title="Slack app" description="The URLs the app's settings point at" className="lg:col-span-2">
          <dl className="grid gap-4 text-sm lg:grid-cols-2">
            {status && (
              <UrlField label="Request URL" hint="Event Subscriptions, Interactivity and the /mitten command.">
                {`${status.baseUrl}/slack/events`}
              </UrlField>
            )}
            <UrlField
              label="Console sign-in redirect"
              hint={
                <>
                  OAuth & Permissions
                  <Icon name="chevronRight" className="mx-0.5 inline size-3 align-[-2px]" />
                  Redirect URLs.
                </>
              }
            >
              {`${consoleOrigin}/api/auth/slack/callback`}
            </UrlField>
          </dl>
          <div className="mt-5 border-t border-line pt-4">
            <h3 className="mb-2 text-xs font-medium text-faint">Scopes</h3>
            <ScopesPanel report={scopes} />
          </div>
        </Card>
      </div>
    </>
  )
}

function UrlField({ label, hint, children }: { label: string; hint: React.ReactNode; children: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-faint">{label}</dt>
      <dd className="mt-1">
        <CopyField value={children} />
      </dd>
      <dd className="mt-1 text-xs text-faint">{hint}</dd>
    </div>
  )
}

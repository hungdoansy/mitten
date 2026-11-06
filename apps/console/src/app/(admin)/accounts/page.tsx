import Link from "next/link"

import { type AccountList, DEFAULT_PAGE_SIZE, PROVIDERS, parseProviderFilter, parseQuery } from "@mitten/wire"

import { ActionButton } from "@/components/action-button"
import { BotError } from "@/components/bot-error"
import { NotAuthorized } from "@/components/not-authorized"
import { DegradedNotice, EmptyState } from "@/components/states"
import {
  Badge,
  Card,
  ExternalLink,
  PageHeader,
  Pager,
  Table,
  Td,
  buttonClass,
  inputClass,
  linkClass,
} from "@/components/ui"
import { requireAdminPage } from "@/lib/auth/guards"
import { botGet } from "@/lib/bot-api"
import { formatDateTime, gitProfileUrl, plural, providerLabel, timeAgo } from "@/lib/format"

import { unlinkAccount } from "../actions"

export const metadata = { title: "Linked accounts" }

export const dynamic = "force-dynamic"

/**
 * Who linked which git account. Linking is what puts a person's Slack name and avatar on their
 * reviews and comments and lets mitten mention them; unlinking here revokes the token at the host
 * and deletes the link, the same as the person running `/mitten unlink`.
 */
export default async function AccountsPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const auth = await requireAdminPage()
  if (!auth.ok) return <NotAuthorized reason={auth.reason} />

  const params = await searchParams
  // Read here only to fill the filter form and build links; the bot parses them again itself.
  const provider = parseProviderFilter(params.provider)
  const query = parseQuery(params.q)

  const result = await botGet<AccountList>(auth.session, "/accounts", params)
  if (!result.ok) return <BotError error={result.error} />
  const { total, page, size, rows: links, slackUnavailable } = result.data
  const now = Date.now()

  const pageHref = (target: number, targetSize = size) => {
    const qs = new URLSearchParams()
    if (provider) qs.set("provider", provider)
    if (query) qs.set("q", query)
    if (targetSize !== DEFAULT_PAGE_SIZE) qs.set("size", String(targetSize))
    if (target > 1) qs.set("page", String(target))
    const s = qs.toString()
    return s ? `/accounts?${s}` : "/accounts"
  }

  return (
    <>
      <PageHeader
        title="Linked accounts"
        description="Slack members who linked a GitHub or GitLab account. Unlink someone who left, or whose account changed hands."
      />

      <form method="get" action="/accounts" className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-64 flex-col gap-1">
          <span className="text-xs font-medium text-muted">Search</span>
          <input
            type="search"
            name="q"
            defaultValue={query ?? ""}
            placeholder="Git username or Slack name"
            className={inputClass}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted">Provider</span>
          <select name="provider" defaultValue={provider ?? ""} className={inputClass}>
            <option value="">Any</option>
            {Object.values(PROVIDERS).map(({ column, name }) => (
              <option key={column} value={column}>
                {name}
              </option>
            ))}
          </select>
        </label>
        {size !== DEFAULT_PAGE_SIZE && <input type="hidden" name="size" value={size} />}
        <button type="submit" className={buttonClass.primary}>
          Filter
        </button>
        {(provider || query) && (
          <Link href="/accounts" className="py-2 text-sm text-muted hover:text-fg">
            Clear
          </Link>
        )}
      </form>

      {slackUnavailable && <DegradedNotice>Slack could not be reached, so some members show as ids.</DegradedNotice>}

      {total === 0 ? (
        <EmptyState>
          {provider || query ? (
            <>
              No linked accounts match.{" "}
              <Link href="/accounts" className={linkClass}>
                Clear the filter
              </Link>
              .
            </>
          ) : (
            <>
              Nobody has linked an account yet. Members link theirs with{" "}
              <code className="font-mono">/mitten link github</code> or{" "}
              <code className="font-mono">/mitten link gitlab</code>.
            </>
          )}
        </EmptyState>
      ) : (
        <Card title={plural(total, "linked account")} flush>
          <Table head={["Slack member", "Git account", "Linked", ""]}>
            {links.map((link) => {
              const person = link.person
              return (
                <tr key={link.id}>
                  <Td>
                    <span className="flex items-center gap-2.5">
                      {person?.avatarUrl ? (
                        // A Slack CDN avatar; next/image would need the host allowlisted for a 24px icon.
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={person.avatarUrl} alt="" className="size-6 rounded-md" />
                      ) : (
                        <span className="size-6 rounded-md bg-sunken" />
                      )}
                      <span className="font-medium">{person?.name ?? link.slackUserId}</span>
                    </span>
                  </Td>
                  <Td>
                    <span className="flex items-center gap-2">
                      <Badge tone="neutral">{providerLabel(link.provider)}</Badge>
                      <ExternalLink href={gitProfileUrl(link.host, link.username)}>
                        <span className="font-mono text-xs">{link.username}</span>
                      </ExternalLink>
                      {link.host !== "github.com" && link.host !== "gitlab.com" && (
                        <span className="text-xs text-faint">on {link.host}</span>
                      )}
                    </span>
                  </Td>
                  <Td className="text-xs text-muted">
                    <span title={formatDateTime(link.createdAt)}>{timeAgo(link.createdAt, now)}</span>
                  </Td>
                  <Td className="text-right">
                    <ActionButton
                      action={unlinkAccount.bind(null, link.id)}
                      label="Unlink"
                      icon="unlink"
                      variant="danger"
                      confirm={`Unlink ${link.username} (${providerLabel(link.provider)}) from ${person?.name ?? link.slackUserId}? Their token is revoked at the host, and their posts go back to showing their git username until they link again.`}
                    />
                  </Td>
                </tr>
              )
            })}
          </Table>
          <Pager page={page} total={total} pageSize={size} href={pageHref} />
        </Card>
      )}
    </>
  )
}

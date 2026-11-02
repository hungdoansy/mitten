import type { AccessSettingsView } from "@mitten/wire"

import { BotError } from "@/components/bot-error"
import { NotAuthorized } from "@/components/not-authorized"
import { PageHeader } from "@/components/ui"
import { requireAdminPage } from "@/lib/auth/guards"
import { botGet } from "@/lib/bot-api"
import { formatDateTime } from "@/lib/format"

import { SettingsForm } from "./settings-form"

export const metadata = { title: "Settings" }

export const dynamic = "force-dynamic"

/**
 * Who may use mitten where: the defaults for new and shared channels, for each kind of person,
 * and whether admins are DMed about approvals. Every change is reviewed before it saves.
 */
export default async function SettingsPage() {
  const auth = await requireAdminPage()
  if (!auth.ok) return <NotAuthorized reason={auth.reason} />

  const result = await botGet<AccessSettingsView>(auth.session, "/settings")
  const header = (
    <PageHeader
      title="Settings"
      description="Where mitten works and who can track PRs with it. Changes take effect when you save them, after a review of what each one does."
    />
  )
  if (!result.ok) {
    return (
      <>
        {header}
        <BotError error={result.error} />
      </>
    )
  }
  const view = result.data

  return (
    <>
      {header}
      {view.updatedByEmail && view.updatedAt && (
        <p className="-mt-3 text-xs text-faint">
          Last saved by {view.updatedByEmail} on {formatDateTime(view.updatedAt)}.
        </p>
      )}
      <SettingsForm view={view} />
    </>
  )
}

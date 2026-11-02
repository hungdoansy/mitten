import type { SidebarStatus } from "@mitten/wire"

import { NotAuthorized } from "@/components/not-authorized"
import { type BotState, Sidebar, type Waiting } from "@/components/sidebar"
import { requireAdminPage } from "@/lib/auth/guards"
import type { SessionPayload } from "@/lib/auth/session"
import { botGet } from "@/lib/bot-api"

/**
 * The authorization boundary for every page beneath it, and the console's frame: the sidebar
 * and the content column. `requireAdminPage` redirects only the unauthenticated; an
 * authenticated non-admin gets the terminal 403 below rather than another trip through Slack,
 * which would re-authenticate them successfully and return them here forever.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const check = await requireAdminPage()

  if (!check.ok) return <NotAuthorized reason={check.reason} />

  return (
    <div className="min-h-screen">
      <Sidebar email={check.session.email} {...await sidebarStatus(check.session)} />
      <div className="lg:pl-60">
        <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6 lg:px-10 lg:py-10">
          {children}
        </main>
      </div>
    </div>
  )
}

/**
 * The badges: on Health, failed jobs or that the bot is paused or not answering; on Channels and
 * Users, what waits for an admin.
 */
async function sidebarStatus(
  session: SessionPayload
): Promise<{ failedJobs: number; bot: BotState; waiting: Waiting }> {
  const result = await botGet<SidebarStatus>(session, "/status")
  if (!result.ok) return { failedJobs: 0, bot: "unreachable", waiting: { channels: 0, people: 0 } }
  return {
    failedJobs: result.data.failedJobs ?? 0,
    bot: result.data.paused ? "paused" : "running",
    waiting: { channels: result.data.waitingChannels ?? 0, people: result.data.refusedPeople ?? 0 },
  }
}

// auth-public: the sign-in page, which by definition has no session yet.
import { cookies } from "next/headers"
import { redirect } from "next/navigation"

import { LogoMark } from "@/components/logo-mark"
import { buttonClass } from "@/components/ui"
import { checkAdmin } from "@/lib/auth/require-admin"
import { SESSION_COOKIE } from "@/lib/auth/session"
import { signInNotice } from "@/lib/auth/sign-in"

export const metadata = { title: "Sign in" }

export const dynamic = "force-dynamic"

/**
 * Where a visitor without a session lands, instead of being sent straight to Slack: one button,
 * and a line saying why they are here when sign-out or a refused sign-in brought them.
 */
export default async function SignIn({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  // Already signed in as an admin: nothing to do here.
  if (checkAdmin((await cookies()).get(SESSION_COOKIE)?.value).ok) redirect("/")

  const notice = signInNotice(await searchParams)

  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="flex w-full max-w-sm flex-col items-center gap-6 rounded-2xl border border-line bg-raised px-8 py-10 text-center">
        <LogoMark id="sign-in-mark" size={44} />
        <div>
          <h1 className="text-xl font-semibold tracking-tight">mitten console</h1>
          <p className="mt-1.5 text-sm text-muted">
            Sign in with the Slack account on this console&rsquo;s admin list.
          </p>
        </div>
        {notice && (
          <p
            role={notice.tone === "bad" ? "alert" : "status"}
            className={`w-full rounded-lg px-3 py-2 text-sm ${notice.tone === "bad" ? "bg-red-soft text-red-ink" : "bg-sunken text-muted"}`}
          >
            {notice.text}
          </p>
        )}
        {/* A form, not a link: the target is a route handler that redirects to Slack, not a page to prefetch. */}
        <form method="get" action="/api/auth/slack/start" className="w-full">
          <button type="submit" className={`${buttonClass.primary} w-full py-2.5`}>
            Sign in with Slack
          </button>
        </form>
      </div>
    </main>
  )
}

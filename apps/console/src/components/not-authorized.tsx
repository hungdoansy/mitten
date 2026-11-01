import { LogoMark } from "./logo-mark"

/**
 * The terminal refusal, shared by the layout and by every page beneath it.
 *
 * Never a redirect: an authenticated non-admin sent to sign-in re-authenticates
 * successfully and lands back here, forever.
 */
export function NotAuthorized({ reason }: { reason: "not-admin" | "workspace-unconfigured" | "no-session" }) {
  const message =
    reason === "workspace-unconfigured"
      ? "This console has no Slack workspace configured, so it cannot authenticate anyone. Set SLACK_TEAM_ID and CONSOLE_ADMIN_EMAILS."
      : "Your Slack account is not on the admin list for this console."

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-8 text-center">
      <LogoMark id="refusal-mark" size={40} />
      <h1 className="text-xl font-semibold tracking-tight">Not authorized</h1>
      <p className="max-w-md text-sm text-muted">{message}</p>
      {reason === "not-admin" && (
        <form method="post" action="/api/auth/sign-out">
          <button type="submit" className="text-sm text-red-ink underline-offset-2 hover:underline">
            Sign out and use another account
          </button>
        </form>
      )}
    </main>
  )
}

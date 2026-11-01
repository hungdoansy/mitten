/**
 * What the sign-in page says above its button. Sign-out and every refused callback land there
 * with a query naming why, so the admin reads one sentence and can try again with one click.
 */
export type SignInNotice = { tone: "info" | "bad"; text: string }

const REFUSALS: Record<string, string> = {
  "not-admin": "That Slack account is not on this console's admin list. Sign in with another one, or ask to be added.",
  "wrong-workspace": "That Slack account is in a different workspace from the one this console runs for.",
  "no-email": "Slack did not share a verified email for that account, so the console cannot check it.",
  "workspace-unconfigured":
    "This console has no Slack workspace configured. Set SLACK_TEAM_ID and CONSOLE_ADMIN_EMAILS.",
  "invalid-state": "That sign-in link expired or was already used. Start again.",
  "missing-code": "Slack sent you back without signing you in. Start again.",
  "exchange-failed": "Slack could not confirm the sign-in. Start again.",
}

export function signInNotice(params: { [key: string]: string | string[] | undefined }): SignInNotice | null {
  const error = params.error
  if (typeof error === "string") {
    return { tone: "bad", text: REFUSALS[error] ?? "Signing in did not work. Start again." }
  }
  if (params["signed-out"] === "1") return { tone: "info", text: "You are signed out." }
  if (params.expired === "1") return { tone: "info", text: "Your session ended. Sign in again to continue." }
  return null
}

const HTML_ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
}

/** Encode text so it is safe inside an HTML element or a quoted attribute value. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => HTML_ENTITIES[char] ?? char)
}

export interface OAuthResultPageOptions {
  /** Text for the browser tab. */
  title: string
  /** Colors the heading green on success, red on failure. */
  ok: boolean
  heading: string
  /** One paragraph each, rendered in this order. */
  lines: string[]
}

const PAGE_STYLE = [
  "body{margin:0;padding:48px 16px;font:16px/1.5 system-ui,sans-serif;text-align:center}",
  "main{max-width:420px;margin:0 auto}",
  "h1.success{color:#1a7f37}",
  "h1.error{color:#cf222e}",
  "form{display:inline-block;margin:8px}",
  "button{font:inherit;padding:8px 20px;border-radius:6px;border:1px solid #888;cursor:pointer}",
  "button.primary{background:#1a7f37;color:#fff;border-color:#1a7f37}",
].join("")

/**
 * The page the browser lands on after the GitHub or Slack OAuth round trip. Both callbacks render
 * through here so they cannot drift apart on escaping, which matters because a failure line can
 * quote the provider's error for a `code` that anyone can put in the callback URL.
 */
export function renderOAuthResultPage({ title, ok, heading, lines }: OAuthResultPageOptions): string {
  const paragraphs = lines.map((line) => `<p>${escapeHtml(line)}</p>`)
  return [
    "<!DOCTYPE html>",
    '<html lang="en">',
    `<head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>${PAGE_STYLE}</style></head>`,
    "<body><main>",
    `<h1 class="${ok ? "success" : "error"}">${escapeHtml(heading)}</h1>`,
    ...paragraphs,
    "</main></body>",
    "</html>",
    "",
  ].join("\n")
}

export interface LinkConfirmPageOptions {
  /** "GitHub" or "GitLab". */
  providerName: string
  username: string
  /** The Slack user's name, or null to show their id. */
  slackName: string | null
  slackUserId: string
  pendingId: string
}

/**
 * The page after the host's authorize step: the link is not stored until the person says the Slack
 * user named here is them. Both buttons post back to `confirm`, next to the callback.
 */
export function renderLinkConfirmPage(options: LinkConfirmPageOptions): string {
  const { providerName, username, slackName, slackUserId, pendingId } = options
  const slack = slackName ? `${slackName} (${slackUserId})` : slackUserId
  const button = (decision: "confirm" | "cancel", label: string) =>
    [
      '<form method="post" action="confirm">',
      `<input type="hidden" name="pending" value="${escapeHtml(pendingId)}">`,
      `<input type="hidden" name="decision" value="${decision}">`,
      `<button type="submit"${decision === "confirm" ? ' class="primary"' : ""}>${escapeHtml(label)}</button>`,
      "</form>",
    ].join("")
  return [
    "<!DOCTYPE html>",
    '<html lang="en">',
    `<head><meta charset="utf-8"><title>Connect ${escapeHtml(providerName)}</title><style>${PAGE_STYLE}</style></head>`,
    "<body><main>",
    `<h1>Connect ${escapeHtml(providerName)} to Slack?</h1>`,
    `<p>${escapeHtml(providerName)} account <strong>@${escapeHtml(username)}</strong> will be linked to the Slack user <strong>${escapeHtml(slack)}</strong>.</p>`,
    "<p>Your comments and reviews will post under that Slack name. If that is not you, cancel: someone may have sent you their link.</p>",
    button("confirm", "Connect"),
    button("cancel", "Cancel"),
    "</main></body>",
    "</html>",
    "",
  ].join("\n")
}

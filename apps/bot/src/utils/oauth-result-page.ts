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

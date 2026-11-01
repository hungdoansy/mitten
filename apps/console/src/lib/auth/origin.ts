/**
 * The origin the browser actually used, for URLs that leave the server: the Slack
 * `redirect_uri` and the redirects around sign-in.
 *
 * Not `request.url`'s origin. Next builds that from its own listening host and only the
 * forwarded protocol, so behind a tunnel or TLS proxy it reads `https://localhost:7061`,
 * which Slack rejects as an unregistered redirect URI and no browser can follow.
 *
 * Trusting the headers is safe here: a forged host only produces a `redirect_uri` that is
 * not in the Slack app's list, and Slack refuses it.
 */
export function publicOrigin(request: Request): string {
  return originFromHeaders(request.headers, request.url)
}

/**
 * The same, from a server component's `headers()`, where there is no `request.url` to fall back
 * on: an origin with neither header present is `http://localhost`.
 */
export function originFromHeaders(headers: Headers, fallbackUrl = "http://localhost"): string {
  const url = new URL(fallbackUrl)
  // A chain of proxies appends to these; the first entry is the one the browser reached.
  const first = (name: string) => headers.get(name)?.split(",")[0]?.trim() || undefined
  const host = first("x-forwarded-host") ?? first("host") ?? url.host
  const proto = first("x-forwarded-proto") ?? url.protocol.replace(/:$/, "")
  return `${proto}://${host}`
}

import type { RequestHandler } from "express"

/**
 * Turns away a body larger than `maxBytes` before anything reads it. For routes whose reader has
 * no limit of its own, like Bolt's `ExpressReceiver`, which buffers the whole body before it checks
 * Slack's signature: without this, anyone could make it hold gigabytes.
 *
 * Requires `Content-Length`: Node's parser never delivers more than it declares, so the header
 * bounds the read, while a chunked body has no bound to check up front. Slack always sends it.
 */
export function requireBodyUnder(maxBytes: number): RequestHandler {
  return (req, res, next) => {
    if (req.method === "GET" || req.method === "HEAD") return next()
    const declared = req.headers["content-length"]
    if (declared === undefined) {
      res.status(411).end()
      return
    }
    if (!/^\d+$/.test(declared) || Number(declared) > maxBytes) {
      res.status(413).end()
      return
    }
    next()
  }
}

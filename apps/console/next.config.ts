import path from "node:path"

import dotenv from "dotenv"
import type { NextConfig } from "next"

// Next loads .env from the app directory, and this workspace keeps a single .env at
// the root — the same one apps/bot anchors to. Loaded here because next.config.ts is
// evaluated before the dev server and the build, so the values reach both. It is
// inert in the container, where compose injects the environment directly and this
// path matches nothing.
dotenv.config({ path: path.join(__dirname, "../../.env") })

const nextConfig: NextConfig = {
  // No `output: "standalone"`: its file tracing does not survive this workspace. The
  // traced tree omits @swc/helpers and never materialises workspace packages as a resolvable
  // package, so the server dies at boot with MODULE_NOT_FOUND. The image ships a pruned
  // `pnpm deploy` tree and runs `next start` instead.
  // Tracing defaults to this app's own directory, which would exclude @mitten/wire
  // entirely — it lives two levels up. Point it at the workspace root so the trace can reach it.
  outputFileTracingRoot: path.join(__dirname, "../../"),

  // `pnpm dev:console` is signed into through an HTTPS tunnel (docs/console.md), and Next's dev
  // server refuses its own scripts to any other origin. Without this the page renders but never
  // hydrates: every button that needs JavaScript, the theme switch among them, does nothing.
  // Dev only; `next start` ignores it.
  allowedDevOrigins: ["*.ngrok-free.app", "*.ngrok-free.dev", "*.ngrok.app", "*.ngrok.io"],
}

export default nextConfig

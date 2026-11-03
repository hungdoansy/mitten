import { readFile } from "node:fs/promises"
import path from "node:path"

import { doc } from "@/links"

// Built once into out/setup.md: the static export runs this handler at build time.
export const dynamic = "force-static"

/**
 * docs/setup.md, the guide's AI copy, served next to the page people read. Read from the repository
 * at build time, so the two can't drift; pages.yml redeploys when it changes. Its relative links
 * (`pr-tracking.md`) would resolve against the site here, so they point at GitHub instead.
 */
export async function GET(): Promise<Response> {
  const markdown = await readFile(path.join(process.cwd(), "../../docs/setup.md"), "utf8")
  const body = markdown.replace(
    /\]\((?!https?:|#|mailto:)([^)]+)\)/g,
    (_, target: string) => `](${doc(path.posix.join("docs", target))})`
  )
  return new Response(body, { headers: { "Content-Type": "text/markdown; charset=utf-8" } })
}

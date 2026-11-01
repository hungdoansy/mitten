"use client"

import { useEffect, useState } from "react"

const CACHE_KEY = "mitten-stars"
const CACHE_MS = 60 * 60 * 1000

/**
 * The header's GitHub link, with the repository's star count beside it once there is one. The
 * page is static, so the count is fetched in the browser; a private repository answers 404 and
 * the link stays an icon. Cached for an hour per visitor, well inside GitHub's anonymous limit.
 */
export function GitHubLink({ repo, children }: { repo: string; children: React.ReactNode }) {
  const [stars, setStars] = useState<number | null>(null)

  useEffect(() => {
    try {
      const cached = JSON.parse(sessionStorage.getItem(CACHE_KEY) ?? "null") as { n: number; at: number } | null
      if (cached && Date.now() - cached.at < CACHE_MS) {
        setStars(cached.n)
        return
      }
    } catch {}

    const controller = new AbortController()
    const path = new URL(repo).pathname
    fetch(`https://api.github.com/repos${path}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { stargazers_count?: number } | null) => {
        if (typeof data?.stargazers_count !== "number") return
        setStars(data.stargazers_count)
        try {
          sessionStorage.setItem(CACHE_KEY, JSON.stringify({ n: data.stargazers_count, at: Date.now() }))
        } catch {}
      })
      .catch(() => {})
    return () => controller.abort()
  }, [repo])

  // Zero reads as an empty room, so the count waits for the first star.
  const shown = stars ? new Intl.NumberFormat("en", { notation: "compact" }).format(stars) : null

  return (
    <a
      href={repo}
      aria-label={shown ? `mitten on GitHub, ${stars} stars` : "mitten on GitHub"}
      className={
        shown
          ? "flex h-9 items-center gap-2 rounded-lg border border-line px-2.5 text-muted transition-colors hover:border-line-strong hover:text-fg"
          : "grid size-9 place-items-center rounded-lg text-muted transition-colors hover:text-fg"
      }
    >
      {children}
      {shown && (
        <span className="mono flex items-center gap-1 text-[12px] text-fg">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className="text-red">
            <path d="M8 .25a.75.75 0 0 1 .673.418l1.882 3.815 4.21.612a.75.75 0 0 1 .416 1.279l-3.046 2.97.719 4.192a.751.751 0 0 1-1.088.791L8 12.347l-3.766 1.98a.75.75 0 0 1-1.088-.79l.72-4.194L.818 6.374a.75.75 0 0 1 .416-1.28l4.21-.611L7.327.668A.75.75 0 0 1 8 .25Z" />
          </svg>
          {shown}
        </span>
      )}
    </a>
  )
}

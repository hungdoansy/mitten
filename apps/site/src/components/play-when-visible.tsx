"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"

/**
 * Holds its children's CSS animations until they scroll into view, so a demo below the fold
 * plays when someone reaches it. The hold is CSS keyed on the `js` class the head script sets,
 * so without JavaScript the animations simply run.
 */
export function PlayWhenVisible({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [playing, setPlaying] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setPlaying(true)
          observer.disconnect()
        }
      },
      { threshold: 0.45 }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return (
    <div ref={ref} className="play-when-visible" data-playing={playing || undefined}>
      {children}
    </div>
  )
}

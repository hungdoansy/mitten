"use client"

import { useEffect, useState } from "react"

import { THEME_STORAGE_KEY, type ThemeChoice, isThemeChoice, resolvesDark } from "@/lib/theme"

import { Icon, type IconName } from "./icons"

const CHOICES: { value: ThemeChoice; label: string; icon: IconName }[] = [
  { value: "light", label: "Light", icon: "sun" },
  { value: "dark", label: "Dark", icon: "moon" },
  { value: "system", label: "System", icon: "system" },
]

function readChoice(): ThemeChoice {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY)
    return isThemeChoice(stored) ? stored : "system"
  } catch {
    return "system"
  }
}

/** A three-way segmented switch. The pre-paint script in app/layout.tsx applies the stored choice on load. */
export function ThemeToggle() {
  // null until mounted: the server cannot know the stored choice, so no segment is marked
  // during hydration rather than the wrong one.
  const [choice, setChoice] = useState<ThemeChoice | null>(null)

  useEffect(() => setChoice(readChoice()), [])

  useEffect(() => {
    if (!choice) return
    const media = window.matchMedia("(prefers-color-scheme: dark)")
    const apply = () => document.documentElement.classList.toggle("dark", resolvesDark(choice, media.matches))
    apply()
    if (choice !== "system") return
    media.addEventListener("change", apply)
    return () => media.removeEventListener("change", apply)
  }, [choice])

  const pick = (value: ThemeChoice) => {
    setChoice(value)
    try {
      localStorage.setItem(THEME_STORAGE_KEY, value)
    } catch {
      // Blocked storage: the switch still works for this page view.
    }
  }

  return (
    <div role="radiogroup" aria-label="Theme" className="flex rounded-lg border border-line bg-sunken p-0.5">
      {CHOICES.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={choice === option.value}
          aria-label={option.label}
          title={option.label}
          onClick={() => pick(option.value)}
          className="flex flex-1 items-center justify-center rounded-md py-1.5 text-faint transition-colors hover:text-fg aria-checked:bg-raised aria-checked:text-fg aria-checked:shadow-sm"
        >
          <Icon name={option.icon} className="size-3.5" />
        </button>
      ))}
    </div>
  )
}

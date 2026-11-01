/**
 * Light, dark, or follow the system. The choice lives in this browser's localStorage, since it
 * is a per-viewer convenience with nothing to sync.
 */
export type ThemeChoice = "light" | "dark" | "system"

export const THEME_STORAGE_KEY = "mitten-console-theme"

export function isThemeChoice(value: unknown): value is ThemeChoice {
  return value === "light" || value === "dark" || value === "system"
}

/** Whether a choice renders dark, given what the system prefers. */
export function resolvesDark(choice: ThemeChoice, systemDark: boolean): boolean {
  return choice === "dark" || (choice === "system" && systemDark)
}

/**
 * Runs in <head> before first paint, so a dark-mode admin never sees a white flash. Inline and
 * dependency-free on purpose; a storage error (private mode, blocked site data) falls back to
 * the system preference.
 */
export const THEME_SCRIPT = `(function(){try{var c=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});var d=c==="dark"||((c===null||c==="system")&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d)}catch(e){document.documentElement.classList.toggle("dark",window.matchMedia("(prefers-color-scheme: dark)").matches)}})()`

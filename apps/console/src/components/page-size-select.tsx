"use client"

import { useRouter } from "next/navigation"

/**
 * Rows per page. Each choice is a URL the server built (filters kept, back to page 1), so this only
 * navigates; the list itself stays a server render.
 */
export function PageSizeSelect({ size, options }: { size: number; options: { size: number; href: string }[] }) {
  const router = useRouter()
  return (
    <label className="inline-flex items-center gap-1.5">
      <select
        value={size}
        onChange={(event) => {
          const choice = options.find((option) => option.size === Number(event.target.value))
          if (choice) router.push(choice.href)
        }}
        aria-label="Rows per page"
        className="rounded-md border border-line bg-raised px-1.5 py-0.5 text-xs text-fg focus:border-line-strong focus:outline-none"
      >
        {options.map((option) => (
          <option key={option.size} value={option.size}>
            {option.size}
          </option>
        ))}
      </select>
      per page
    </label>
  )
}

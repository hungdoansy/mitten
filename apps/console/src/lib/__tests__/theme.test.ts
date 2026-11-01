import { isThemeChoice, resolvesDark } from "../theme"

describe("theme", () => {
  it("follows the system only when asked to", () => {
    expect(resolvesDark("system", true)).toBe(true)
    expect(resolvesDark("system", false)).toBe(false)
    expect(resolvesDark("light", true)).toBe(false)
    expect(resolvesDark("dark", false)).toBe(true)
  })

  it("accepts only the three stored values", () => {
    expect(isThemeChoice("dark")).toBe(true)
    expect(isThemeChoice("blue")).toBe(false)
    expect(isThemeChoice(null)).toBe(false)
  })
})

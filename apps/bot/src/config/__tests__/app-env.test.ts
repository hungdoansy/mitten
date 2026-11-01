import { resolveAppEnv } from "@/config"

describe("resolveAppEnv", () => {
  it("reads the tier from APP_ENV", () => {
    expect(resolveAppEnv("staging")).toBe("staging")
    expect(resolveAppEnv("production")).toBe("production")
  })

  // The exact shape that broke NODE_ENV: an env file can supply a key with an empty
  // value, and `"" || default` silently resolves to the default. Here the default is the safe
  // direction (non-production), but it must be deliberate rather than incidental.
  it("falls back to development for unset, empty or blank values", () => {
    for (const raw of [undefined, "", "   ", "\t\n"]) {
      expect(resolveAppEnv(raw)).toBe("development")
    }
  })

  it("normalizes casing and surrounding whitespace", () => {
    for (const raw of ["PRODUCTION", "Production", " production ", "\tproduction\n"]) {
      expect(resolveAppEnv(raw)).toBe("production")
    }
  })

  // The whole point of the split: NODE_ENV must not be able to reach this decision. If it
  // could, setting NODE_ENV=production to get JSON logs would also relabel the tier.
  it("ignores NODE_ENV entirely", () => {
    const original = process.env.NODE_ENV

    try {
      process.env.NODE_ENV = "production"
      expect(resolveAppEnv(undefined)).toBe("development")
      expect(resolveAppEnv("staging")).toBe("staging")

      process.env.NODE_ENV = "development"
      expect(resolveAppEnv("production")).toBe("production")
    } finally {
      process.env.NODE_ENV = original
    }
  })

  // `appEnv` is the value of the `env` log tag, and anything tier-shaped compares it to
  // "production" literally. A near-miss must not read as production.
  it('only the production tier compares equal to "production"', () => {
    for (const raw of [undefined, "", "staging", "development", "prod", "preprod", "production-eu"]) {
      expect(resolveAppEnv(raw) === "production").toBe(false)
    }
    expect(resolveAppEnv("production") === "production").toBe(true)
  })
})

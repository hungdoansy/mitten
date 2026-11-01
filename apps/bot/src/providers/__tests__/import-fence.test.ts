import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"

// The core talks to git hosts only through `providers/types` and `providers/registry`. Nothing
// else enforces that: an import of a host SDK or of an adapter's internals type-checks fine,
// and the second provider then quietly misses whatever the shortcut did. This scan does.

const SRC_ROOT = path.resolve(__dirname, "../..")
const PROVIDERS_ROOT = path.resolve(__dirname, "..")
const SKIP_DIRS = new Set(["generated", "node_modules"])

/** Module specifiers in `import … from`, `export … from`, bare `import "…"`, `require()` and `import()`. */
const SPECIFIER = /(?:\bfrom\s+|\bimport\s+|\brequire\(\s*|\bimport\(\s*)["']([^"']+)["']/g

/** Why a specifier is off limits outside `providers/`, or undefined when it is fine. */
export function fenceViolation(specifier: string): string | undefined {
  if (specifier === "octokit" || specifier.startsWith("octokit/") || specifier.startsWith("@octokit/")) {
    return "a GitHub SDK"
  }
  if (specifier === "jsonwebtoken") return "GitHub App auth belongs in providers/github"
  if (/(^|\/)providers\/(github|gitlab)(\/|$)/.test(specifier)) {
    return "an adapter's internals; use providers/registry or providers/types"
  }
  return undefined
}

function tsFilesOutsideProviders(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      return SKIP_DIRS.has(entry.name) || full === PROVIDERS_ROOT ? [] : tsFilesOutsideProviders(full)
    }
    return entry.name.endsWith(".ts") ? [full] : []
  })
}

describe("provider import fence", () => {
  it("lets nothing outside providers/ import a host SDK or an adapter's internals", () => {
    const violations = tsFilesOutsideProviders(SRC_ROOT).flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(SPECIFIER)].flatMap((match) => {
        const reason = fenceViolation(match[1]!)
        return reason ? [`${path.relative(SRC_ROOT, file)}: "${match[1]}" — ${reason}`] : []
      })
    )
    expect(violations).toEqual([])
  })

  it("scans the tree it is meant to scan", () => {
    const files = tsFilesOutsideProviders(SRC_ROOT).map((file) => path.relative(SRC_ROOT, file))
    expect(files).toContain("index.ts")
    expect(files.some((file) => file.startsWith("providers/"))).toBe(false)
  })

  it.each([
    ["@/providers/github/oauth", true],
    ["../providers/gitlab/api", true],
    ["@octokit/rest", true],
    ["octokit", true],
    ["jsonwebtoken", true],
    ["@/providers/registry", false],
    ["@/providers/types", false],
    ["@/services/linking", false],
  ])("classifies %s as a violation: %s", (specifier, isViolation) => {
    expect(fenceViolation(specifier) !== undefined).toBe(isViolation)
  })
})

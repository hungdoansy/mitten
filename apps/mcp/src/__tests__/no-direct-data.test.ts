import fs from "node:fs"
import path from "node:path"

// The bot is the only way into Postgres, Redis and Bull: the MCP server reads and acts through its
// /admin API (`bot-api.ts`), as the console does. This fails the build on the first import that
// would reach past it, and on the dependency that would make such an import possible.

const SRC = path.resolve(__dirname, "..")
const FORBIDDEN = ["@mitten/bot", "@mitten/db", "@prisma/client", "prisma", "ioredis", "bull"]

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(full)
    return /\.(ts|tsx)$/.test(entry.name) ? [full] : []
  })
}

/** Module specifiers a file imports, requires or mocks. */
function specifiers(source: string): string[] {
  const found = source.matchAll(/(?:from\s+|import\s*\(\s*|require\s*\(\s*|jest\.mock\s*\(\s*)["']([^"']+)["']/g)
  return [...found].map((match) => match[1]!)
}

const forbidden = (spec: string) => FORBIDDEN.some((name) => spec === name || spec.startsWith(`${name}/`))

describe("the MCP server's data boundary", () => {
  const files = sourceFiles(SRC)

  it("scans the MCP server's source", () => {
    // A scan that matches nothing passes forever.
    expect(files).toContain(__filename)
    expect(specifiers('import { x } from "bull"\nconst y = require("ioredis")').filter(forbidden)).toEqual([
      "bull",
      "ioredis",
    ])
  })

  it("never imports the database, Redis or Bull", () => {
    const offenders = files
      .filter((file) => file !== __filename)
      .flatMap((file) =>
        specifiers(fs.readFileSync(file, "utf8"))
          .filter(forbidden)
          .map((spec) => `${path.relative(SRC, file)}: ${spec}`)
      )
    expect(offenders).toEqual([])
  })

  it("does not depend on them either", () => {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(SRC, "../package.json"), "utf8")) as {
      dependencies?: Record<string, string>
      devDependencies?: Record<string, string>
    }
    const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })
    expect(deps.filter(forbidden)).toEqual([])
  })
})

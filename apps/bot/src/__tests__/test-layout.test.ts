import { readdirSync } from "node:fs"
import path from "node:path"

// Tests live in a `__tests__/` folder beside the code they test. Jest's testMatch finds a test
// anywhere, so a flat `foo.test.ts` would run green and the layout would erode one file at a
// time. This scan fails on one instead. The console has the same check.

const SRC_ROOT = path.resolve(__dirname, "..")
const SKIP_DIRS = new Set(["generated", "node_modules"])

function testFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return SKIP_DIRS.has(entry.name) ? [] : testFiles(full)
    return /\.test\.tsx?$/.test(entry.name) ? [full] : []
  })
}

const files = testFiles(SRC_ROOT)

describe("test layout", () => {
  it("finds the tests it is supposed to be checking", () => {
    // A scan that matches nothing passes forever.
    expect(files).toContain(__filename)
  })

  it("keeps every test file in a __tests__ folder", () => {
    const flat = files.filter((f) => path.basename(path.dirname(f)) !== "__tests__")
    expect(flat.map((f) => path.relative(SRC_ROOT, f))).toEqual([])
  })
})

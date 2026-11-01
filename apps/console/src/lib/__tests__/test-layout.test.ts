import fs from "node:fs"
import path from "node:path"

// Tests live in a `__tests__/` folder beside the code they test. Jest's testMatch finds a test
// anywhere, so a flat `foo.test.ts` would run green and the layout would erode one file at a
// time. This scan fails on one instead. The bot has the same check.

const SRC_ROOT = path.resolve(__dirname, "../..")
// src/, the root jest.config.cjs searches.
const ROOTS = ["lib", "app"].map((dir) => path.join(SRC_ROOT, dir))

function testFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return testFiles(full)
    return /\.test\.tsx?$/.test(entry.name) ? [full] : []
  })
}

const files = ROOTS.flatMap(testFiles)

describe("test layout", () => {
  it("finds the tests it is supposed to be checking", () => {
    // A scan that matches nothing passes forever.
    expect(files).toContain(__filename)
    expect(files.some((f) => f.startsWith(ROOTS[1]!))).toBe(true)
  })

  it("keeps every test file in a __tests__ folder", () => {
    const flat = files.filter((f) => path.basename(path.dirname(f)) !== "__tests__")
    expect(flat.map((f) => path.relative(SRC_ROOT, f))).toEqual([])
  })
})

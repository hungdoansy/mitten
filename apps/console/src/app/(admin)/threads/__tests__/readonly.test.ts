import fs from "node:fs"
import path from "node:path"

/**
 * Fails CI if the thread mapping screen grows a write.
 *
 * The mapping between a tracked PR and its Slack thread is established by the webhook
 * flow when the PR is first announced. A console edit would leave the row pointing at
 * a message that no longer anchors the conversation, and the damage is invisible until
 * the next webhook posts an update into a thread nobody is reading — long after whoever
 * made the edit has moved on.
 *
 * "Do not add a write here" is a comment, and a comment does not fail a build. This
 * does, for the same reason `lib/auth/__tests__/coverage.test.ts` scans for guards rather than
 * trusting authors to call them.
 */

const SEGMENT = path.resolve(__dirname, "..")
const MUTATING_PRISMA = [
  "create",
  "update",
  "upsert",
  "delete",
  "createMany",
  "updateMany",
  "deleteMany",
  "$executeRaw",
]

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(full)
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [full] : []
  })
}

const files = sourceFiles(SEGMENT)

describe("the threads route is read-only", () => {
  it("finds the files it is supposed to be scanning", () => {
    // A scan that matches nothing passes forever.
    expect(files.length).toBeGreaterThan(0)
    expect(files.some((f) => f.endsWith("page.tsx"))).toBe(true)
  })

  it.each(files.map((f) => [path.basename(f), f]))("%s declares no server action", (_name, file) => {
    const src = fs.readFileSync(file as string, "utf8")
    expect(/^\s*["']use server["']/m.test(src)).toBe(false)
  })

  it("registers no route handler under this segment", () => {
    expect(files.filter((f) => /route\.tsx?$/.test(f))).toEqual([])
  })

  it.each(files.map((f) => [path.basename(f), f]))("%s calls no mutating Prisma method", (_name, file) => {
    const src = fs.readFileSync(file as string, "utf8")
    const found = MUTATING_PRISMA.filter((method) => src.includes(`.${method}(`))
    expect(found).toEqual([])
  })

  it("would catch a write if one were added", () => {
    // Proves the predicate above can fail — without this, a typo in the method list
    // would look exactly like a clean pass.
    const offending = "await prisma.pRTracking.update({ where: { id } })"
    const found = MUTATING_PRISMA.filter((method) => offending.includes(`.${method}(`))

    expect(found).toContain("update")
  })
})

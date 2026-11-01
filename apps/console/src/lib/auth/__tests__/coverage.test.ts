import fs from "node:fs"
import path from "node:path"

/**
 * Fails CI when a route handler or server action can be reached without an
 * authorization check.
 *
 * "Call `requireAdminApi()` at the top of every handler" is a habit, and habits are
 * exactly what this repo already refuses to rely on: `apps/bot/src/utils/__tests__/logging-convention.test.ts`
 * enforces the logging convention by scanning source rather than trusting authors to
 * remember, and CLAUDE.md credits that scan as the reason the convention holds. This
 * is the same mechanism for the same reason — the failure it guards against, a check
 * present in one layer only, is invisible in manual testing because the happy path
 * looks identical either way.
 *
 * A genuinely public route opts out with an `auth-public:` comment naming why. That
 * makes each exemption a visible, reviewable line rather than an omission.
 */

const APP_ROOT = path.resolve(__dirname, "../../../app")
const EXEMPT_MARKER = "auth-public:"
const GUARD_CALLS = ["requireAdminApi", "requireAdminPage", "requireAdminAction"]

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    return entry.isDirectory() ? walk(full) : [full]
  })
}

const files = walk(APP_ROOT)
const rel = (f: string) => path.relative(APP_ROOT, f)

const routeHandlers = files.filter((f) => /\/route\.tsx?$/.test(f))
const serverActionFiles = files.filter((f) => {
  if (!/\.tsx?$/.test(f)) return false
  const src = fs.readFileSync(f, "utf8")
  return /^\s*["']use server["']/m.test(src)
})

/**
 * Every page carries its own check, rather than resting on the (admin) group's layout.
 * Layouts are not re-executed on client-side navigation, so a layout-only check goes
 * stale within a session, and a partial RSC render does not re-run ancestor layouts.
 * Same reason proxy.ts is never the only gate. Pages outside (admin) are scanned too:
 * one added there has no guarded layout at all, and proxy.ts only checks that some
 * cookie is present.
 */
const pages = files.filter((f) => /(^|\/)page\.tsx$/.test(f))

describe("authorization coverage", () => {
  it("finds the routes it is supposed to be scanning", () => {
    // A scan that silently matches nothing passes forever. This is the guard against
    // the guard rotting — the same reason the logging-convention scan asserts a
    // non-empty file count.
    expect(files.length).toBeGreaterThan(0)
    expect(routeHandlers.length).toBeGreaterThan(0)
    expect(pages.length).toBeGreaterThan(0)
  })

  it.each([...routeHandlers, ...serverActionFiles, ...pages].map((f) => [rel(f), f]))(
    "%s calls a guard or declares itself public",
    (_name, file) => {
      const src = fs.readFileSync(file as string, "utf8")
      const guarded = GUARD_CALLS.some((fn) => src.includes(`${fn}(`))
      const exempt = src.includes(EXEMPT_MARKER)

      // Exactly one must hold. Both would mean an exemption comment left on a route
      // that was later gated, which reads as public to anyone skimming.
      expect(guarded || exempt).toBe(true)
      expect(guarded && exempt).toBe(false)
    }
  )

  it("treats an unguarded, unexempted handler as a failure", () => {
    // Proves the check above can fail. Without this, a scan that matched nothing —
    // or a predicate that always returned true — would look identical to a pass.
    const unguarded = "export async function POST() { return Response.json({}) }"
    const guarded =
      'import { requireAdminApi } from "@/lib/auth/guards"\nexport async function POST() { await requireAdminApi() }'
    const check = (src: string) => GUARD_CALLS.some((fn) => src.includes(`${fn}(`)) || src.includes(EXEMPT_MARKER)

    expect(check(unguarded)).toBe(false)
    expect(check(guarded)).toBe(true)
  })
})

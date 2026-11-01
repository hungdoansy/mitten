import { createSession, SESSION_COOKIE } from "../session"

const mockConfig = {
  appEnv: "production",
  adminEmails: ["admin@example.com"],
  slack: { teamId: "" },
  session: { secret: "console-session-secret-for-tests", maxAgeSeconds: 12 * 60 * 60 },
}
// A getter, because jest.mock is hoisted above the const it reads.
jest.mock("@/lib/config", () => ({
  get config() {
    return mockConfig
  },
}))

const cookieStore = new Map<string, { value: string }>()
const redirected: string[] = []

jest.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => cookieStore.get(name) }),
}))

jest.mock("next/navigation", () => ({
  redirect: (to: string) => {
    redirected.push(to)
    throw new Error("NEXT_REDIRECT")
  },
}))

jest.mock("next/server", () => ({
  NextResponse: {
    json: (body: unknown, init: { status: number }) => ({ body, status: init.status }),
  },
}))

import { requireAdminApi, requireAdminPage } from "../guards"

const ADMIN = () => "admin@example.com"

beforeEach(() => {
  cookieStore.clear()
  redirected.length = 0
  mockConfig.slack.teamId = "T0AAAAAAA"
})

const signIn = (email: string) =>
  cookieStore.set(SESSION_COOKIE, { value: createSession({ email, slackUserId: "U123" }) })

describe("requireAdminApi — the gate route handlers and server actions must call", () => {
  it("refuses an unauthenticated request with 401 and no session", async () => {
    const result = await requireAdminApi()
    // The caller returns this response instead of proceeding, so no handler body —
    // and therefore no database write — ever runs.
    expect(result).toMatchObject({ response: { status: 401 } })
    expect("session" in result).toBe(false)
  })

  it("refuses an authenticated non-admin with 403, not 401", async () => {
    signIn("stranger@example.com")
    expect(await requireAdminApi()).toMatchObject({ response: { status: 403 } })
  })

  it("admits an admin and hands back the session used for attribution", async () => {
    signIn(ADMIN())
    const result = await requireAdminApi()
    expect(result).toMatchObject({ session: { email: ADMIN(), slackUserId: "U123" } })
  })

  it("refuses a forged cookie the same way as an absent one", async () => {
    cookieStore.set(SESSION_COOKIE, { value: "forged.cookie" })
    expect(await requireAdminApi()).toMatchObject({ response: { status: 401 } })
  })
})

describe("requireAdminPage — independent of the proxy", () => {
  it("still refuses a non-admin when no proxy has run at all", async () => {
    // Nothing here consults proxy.ts. This is the property that survives renaming
    // proxy.ts to middleware.ts, which Next 16 silently ignores at build.
    signIn("stranger@example.com")
    const check = await requireAdminPage()
    expect(check).toMatchObject({ ok: false, reason: "not-admin" })
    expect(redirected).toHaveLength(0)
  })

  it("redirects only the unauthenticated, never the merely unauthorized", async () => {
    // An authenticated non-admin sent to sign-in re-authenticates successfully and
    // returns here — the loop this distinction prevents.
    await expect(requireAdminPage()).rejects.toThrow("NEXT_REDIRECT")
    expect(redirected).toEqual(["/sign-in?expired=1"])
  })

  it("admits an admin without redirecting", async () => {
    signIn(ADMIN())
    expect((await requireAdminPage()).ok).toBe(true)
    expect(redirected).toHaveLength(0)
  })
})

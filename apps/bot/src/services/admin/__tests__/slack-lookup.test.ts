import { resolveChannelNames, usersNamed } from "@/services/admin/slack-lookup"

const NAMES: Record<string, string> = { U1: "Alice Nguyen", U2: "bob", U3: "Alicia" }

const fetchImpl = jest.fn(async (url: string) => {
  const id = new URL(url).searchParams.get("user") ?? ""
  return {
    json: async () =>
      NAMES[id] ? { ok: true, user: { profile: { display_name: NAMES[id] } } } : { ok: false, error: "user_not_found" },
  } as unknown as Response
}) as unknown as typeof fetch

describe("usersNamed", () => {
  it("returns the ids whose Slack name contains the text, in any case", async () => {
    expect(await usersNamed(["U1", "U2", "U3"], "ALI", fetchImpl)).toEqual(["U1", "U3"])
  })

  it("ignores a leading @, as admins type a Slack mention", async () => {
    expect(await usersNamed(["U1", "U2"], "@bob", fetchImpl)).toEqual(["U2"])
  })

  it("matches nobody for blank text, without asking Slack", async () => {
    ;(fetchImpl as jest.Mock).mockClear()
    expect(await usersNamed(["U1"], " @ ", fetchImpl)).toEqual([])
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})

describe("resolveChannelNames", () => {
  const okResponse = (name: string) => ({ json: async () => ({ ok: true, channel: { name } }) }) as unknown as Response

  it("resolves ids to names", async () => {
    const fetchImpl = jest.fn().mockResolvedValue(okResponse("engineering"))
    const { names, unavailable } = await resolveChannelNames(["C1"], fetchImpl as unknown as typeof fetch)

    expect(names.get("C1")).toBe("engineering")
    expect(unavailable).toBe(false)
  })

  it("deduplicates ids before calling Slack", async () => {
    const fetchImpl = jest.fn().mockResolvedValue(okResponse("engineering"))
    await resolveChannelNames(["C1", "C1", "C1"], fetchImpl as unknown as typeof fetch)

    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it("omits an id Slack refuses rather than throwing", async () => {
    const fetchImpl = jest.fn().mockResolvedValue({
      json: async () => ({ ok: false, error: "channel_not_found" }),
    } as unknown as Response)

    const { names, unavailable } = await resolveChannelNames(["C_GONE"], fetchImpl as unknown as typeof fetch)

    expect(names.has("C_GONE")).toBe(false)
    // A deleted channel is an answer, not an outage — no banner for it.
    expect(unavailable).toBe(false)
  })

  it("survives a network failure and still resolves its other ids", async () => {
    // One bad channel must not cost the whole page its names.
    const fetchImpl = jest.fn(async (url: string) =>
      url.includes("C_BAD") ? Promise.reject(new Error("ECONNRESET")) : okResponse("general")
    )

    const { names, unavailable } = await resolveChannelNames(["C_BAD", "C_OK"], fetchImpl as unknown as typeof fetch)

    expect(names.has("C_BAD")).toBe(false)
    expect(names.get("C_OK")).toBe("general")
    expect(unavailable).toBe(true)
  })

  it("ignores empty ids without calling Slack", async () => {
    const fetchImpl = jest.fn()
    const { names, unavailable } = await resolveChannelNames(["", ""], fetchImpl as unknown as typeof fetch)

    expect(fetchImpl).not.toHaveBeenCalled()
    expect(names.size).toBe(0)
    expect(unavailable).toBe(false)
  })

  it.each([["missing_scope"], ["ratelimited"], ["invalid_auth"], ["fatal_error"]])(
    "reports %s as unavailable, unlike channel_not_found",
    async (error) => {
      // The page looks identical either way — a column of raw ids — so the caller has
      // no way to tell an outage from a set of deleted channels except this flag.
      const fetchImpl = jest.fn().mockResolvedValue({ json: async () => ({ ok: false, error }) } as unknown as Response)

      const { unavailable } = await resolveChannelNames(["C1"], fetchImpl as unknown as typeof fetch)

      expect(unavailable).toBe(true)
    }
  )
})

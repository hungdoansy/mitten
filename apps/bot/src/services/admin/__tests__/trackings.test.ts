const mockPrisma = {
  pRTracking: { count: jest.fn(), findMany: jest.fn(), findUnique: jest.fn() },
  messageDelivery: { groupBy: jest.fn() },
}
jest.mock("@/database/prisma", () => ({ prismaClient: mockPrisma }))
const mockLookup = { resolveChannelNames: jest.fn(), resolveUsers: jest.fn(), usersNamed: jest.fn() }
jest.mock("@/services/admin/slack-lookup", () => ({ ...mockLookup, MAX_NAME_LOOKUPS: 200 }))
const mockReadStaleCheck = jest.fn()
jest.mock("@/services/admin/status", () => ({ readStaleCheck: () => mockReadStaleCheck() }))

import { listTrackings } from "@/services/admin/trackings"

const FILTER = {
  query: null,
  provider: null,
  channel: null,
  status: null,
  quiet: false,
  startedBy: null,
  stale: false,
  page: 1,
  size: 10,
}

const row = (id: number, extra: Record<string, unknown> = {}) => ({
  id,
  url: `https://github.com/acme/app/pull/${id}`,
  provider: "GITHUB",
  repoPath: "acme/app",
  number: id,
  trackingStatus: "TRACKING",
  channelId: "C1",
  channelName: "eng",
  threadTs: "1.1",
  updatedAt: new Date(1000),
  deliveries: [],
  ...extra,
})

beforeEach(() => {
  mockPrisma.pRTracking.count.mockReset().mockResolvedValue(1)
  mockPrisma.pRTracking.findMany.mockReset().mockResolvedValue([])
  mockLookup.resolveChannelNames.mockReset().mockResolvedValue({ names: new Map(), unavailable: false })
  mockLookup.usersNamed.mockReset().mockResolvedValue([])
  mockReadStaleCheck.mockReset().mockResolvedValue(null)
})

describe("listTrackings", () => {
  it("narrows the stale filter to the ids the last check found, and says how each closed", async () => {
    mockReadStaleCheck.mockResolvedValue({
      checkedAt: 1,
      checked: 3,
      unreachable: 0,
      stale: [{ trackingId: 7, state: "merged" }],
    })
    mockPrisma.pRTracking.findMany.mockImplementation(async (args: { select?: { url?: boolean } }) =>
      args.select?.url ? [row(7)] : []
    )

    const list = await listTrackings({ ...FILTER, stale: true })

    expect(mockPrisma.pRTracking.count).toHaveBeenCalledWith({ where: { trackingStatus: "TRACKING", id: { in: [7] } } })
    expect(list.rows[0]?.closedAs).toBe("merged")
    expect(list.staleCheck?.checked).toBe(3)
  })

  it("matches nothing for the stale filter before any check has run", async () => {
    await listTrackings({ ...FILTER, stale: true })
    expect(mockPrisma.pRTracking.count).toHaveBeenCalledWith({ where: { trackingStatus: "TRACKING", id: { in: [] } } })
  })

  it("asks Slack only about channels with no stored name", async () => {
    mockPrisma.pRTracking.findMany.mockImplementation(async (args: { select?: { url?: boolean } }) =>
      args.select?.url ? [row(1), row(2, { channelId: "C2", channelName: null })] : []
    )
    mockLookup.resolveChannelNames.mockResolvedValue({ names: new Map([["C2", "ops"]]), unavailable: false })

    const list = await listTrackings(FILTER)

    expect(mockLookup.resolveChannelNames).toHaveBeenCalledWith(["C2"])
    expect(list.rows.map((r) => r.channel)).toEqual([
      { id: "C1", name: "eng" },
      { id: "C2", name: "ops" },
    ])
  })

  it("never hands back a stored URL that is not http(s)", async () => {
    mockPrisma.pRTracking.findMany.mockImplementation(async (args: { select?: { url?: boolean } }) =>
      args.select?.url ? [row(1, { url: "javascript:alert(1)" })] : []
    )
    expect((await listTrackings(FILTER)).rows[0]?.url).toBeNull()
  })

  it("searches text by repository, channel and the Slack names of who tracked it", async () => {
    mockPrisma.pRTracking.findMany.mockImplementation(async (args: { distinct?: string[] }) =>
      args.distinct?.[0] === "createdByUserId" ? [{ createdByUserId: "U9" }] : []
    )
    mockLookup.usersNamed.mockResolvedValue(["U9"])

    await listTrackings({ ...FILTER, query: { kind: "text", text: "#Ops" } })

    expect(mockLookup.usersNamed).toHaveBeenCalledWith(["U9"], "#Ops")
    expect(mockPrisma.pRTracking.count).toHaveBeenCalledWith({
      where: {
        OR: [
          { repoPath: { contains: "#ops" } },
          { channelName: { contains: "Ops", mode: "insensitive" } },
          { channelId: "#OPS" },
          { createdByUserId: { in: ["U9", "#OPS"] } },
        ],
      },
    })
  })
})

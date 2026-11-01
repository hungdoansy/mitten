const mockPrisma = {
  accountLink: { findUnique: jest.fn() },
  pRTracking: { findMany: jest.fn() },
}
jest.mock("@/database/prisma", () => ({ prismaClient: mockPrisma }))
const mockAdapterFor = jest.fn()
jest.mock("@/providers/registry", () => ({ adapterFor: (kind: string) => mockAdapterFor(kind) }))
const mockUnlink = jest.fn()
jest.mock("@/services/linking", () => ({ unlink: (...args: unknown[]) => mockUnlink(...args) }))
const mockSetJSON = jest.fn()
jest.mock("@/services/redis", () => ({ redisService: { setJSON: mockSetJSON } }))
const mockUntrack = jest.fn()
jest.mock("@/services/slack/untrack", () => ({ untrack: (...args: unknown[]) => mockUntrack(...args) }))
jest.mock("@/utils/logger", () => ({ logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn() } }))

import type Queue from "bull"
import { STALE_CHECK_KEY } from "@/constants/admin"
import { type AdminDeps, runAdminAction } from "@/services/admin/actions"

function fakeQueue(jobs: Record<string, { state: string; retry: jest.Mock }>, failed: { retry: jest.Mock }[] = []) {
  return {
    getJob: async (id: string) => {
      const job = jobs[id]
      return job ? { getState: async () => job.state, retry: job.retry } : null
    },
    getFailed: async () => failed,
  } as unknown as Queue.Queue
}

const deps = (queue: Queue.Queue | null): AdminDeps => ({ queueByName: () => queue })

beforeEach(() => {
  jest.clearAllMocks()
  mockAdapterFor.mockReset()
})

describe("retry_job", () => {
  it("retries a failed job", async () => {
    const retry = jest.fn()
    const result = await runAdminAction(
      { type: "retry_job", queue: "webhook-processing", jobId: "9" },
      deps(fakeQueue({ "9": { state: "failed", retry } }))
    )
    expect(retry).toHaveBeenCalled()
    expect(result.ok).toBe(true)
  })

  it("leaves a job alone once it is no longer failed", async () => {
    const retry = jest.fn()
    const result = await runAdminAction(
      { type: "retry_job", queue: "webhook-processing", jobId: "9" },
      deps(fakeQueue({ "9": { state: "completed", retry } }))
    )
    expect(retry).not.toHaveBeenCalled()
    expect(result).toEqual({ ok: true, message: "That job is no longer failed." })
  })

  it("says so when the job was cleaned up", async () => {
    const result = await runAdminAction(
      { type: "retry_job", queue: "webhook-processing", jobId: "9" },
      deps(fakeQueue({}))
    )
    expect(result.ok).toBe(false)
  })

  it("refuses a queue the bot does not run", async () => {
    const result = await runAdminAction({ type: "retry_job", queue: "nope", jobId: "1" }, deps(null))
    expect(result).toEqual({ ok: false, message: "No queue named nope." })
  })
})

describe("retry_failed", () => {
  it("retries every failed job in the queue and counts them", async () => {
    const failed = [{ retry: jest.fn() }, { retry: jest.fn() }]
    const result = await runAdminAction(
      { type: "retry_failed", queue: "webhook-processing" },
      deps(fakeQueue({}, failed))
    )
    expect(failed.every((job) => job.retry.mock.calls.length === 1)).toBe(true)
    expect(result.message).toBe("Queued 2 failed jobs again.")
  })
})

describe("unlink_account", () => {
  it("unlinks through the same path as /mitten unlink", async () => {
    mockPrisma.accountLink.findUnique.mockResolvedValue({ provider: "GITHUB", slackUserId: "U1", username: "alice" })
    mockAdapterFor.mockReturnValue({ kind: "github", host: "github.com" })
    mockUnlink.mockResolvedValue("revoked")

    const result = await runAdminAction({ type: "unlink_account", linkId: 3 }, deps(null))

    expect(mockUnlink).toHaveBeenCalledWith("github", "U1")
    expect(result).toEqual({ ok: true, message: "Unlinked alice (GitHub)." })
  })

  it("cannot unlink on a provider this bot no longer runs", async () => {
    mockPrisma.accountLink.findUnique.mockResolvedValue({ provider: "GITLAB", slackUserId: "U1", username: "bob" })
    mockAdapterFor.mockReturnValue(undefined)

    const result = await runAdminAction({ type: "unlink_account", linkId: 3 }, deps(null))

    expect(mockUnlink).not.toHaveBeenCalled()
    expect(result.ok).toBe(false)
  })

  it("treats a link that is already gone as done", async () => {
    mockPrisma.accountLink.findUnique.mockResolvedValue(null)
    expect(await runAdminAction({ type: "unlink_account", linkId: 3 }, deps(null))).toEqual({
      ok: true,
      message: "Already unlinked.",
    })
  })
})

describe("stop_tracking", () => {
  it("stops the trackings in the name of the admin who asked", async () => {
    mockUntrack.mockResolvedValue(2)
    const result = await runAdminAction(
      { type: "stop_tracking", trackingIds: [1, 2], actorSlackUserId: "U9" },
      deps(null)
    )
    expect(mockUntrack).toHaveBeenCalledWith({ trackingIds: [1, 2] }, { slackUserId: "U9", source: "console" })
    expect(result.message).toBe("Stopped 2 trackings; the thread gets a confirmation shortly.")
  })

  it("answers instead of throwing when the database fails", async () => {
    mockUntrack.mockRejectedValue(new Error("db down"))
    const result = await runAdminAction({ type: "stop_tracking", trackingIds: [1], actorSlackUserId: "U9" }, deps(null))
    expect(result).toEqual({ ok: false, message: "db down" })
  })
})

describe("check_stale", () => {
  const row = (id: number, number: number) => ({
    id,
    provider: "GITHUB",
    host: "github.com",
    repoPath: "acme/api",
    number,
    url: `https://github.com/acme/api/pull/${number}`,
  })

  it("asks once per PR and flags every tracking of a merged or closed one", async () => {
    // Two threads track PR 1 (merged); PR 2 is open; PR 3 cannot be read.
    mockPrisma.pRTracking.findMany.mockResolvedValue([row(10, 1), row(11, 1), row(12, 2), row(13, 3)])
    const getPr = jest.fn(async (ref: { number: number }) =>
      ref.number === 1 ? { state: "merged" } : ref.number === 2 ? { state: "open" } : null
    )
    mockAdapterFor.mockReturnValue({ kind: "github", host: "github.com", getPr })

    const result = await runAdminAction({ type: "check_stale" }, deps(null))

    expect(getPr).toHaveBeenCalledTimes(3)
    const saved = mockSetJSON.mock.calls[0]
    expect(saved[0]).toBe(STALE_CHECK_KEY)
    expect(saved[1]).toEqual(
      expect.objectContaining({
        checked: 3,
        unreachable: 1,
        stale: [
          { trackingId: 10, state: "merged" },
          { trackingId: 11, state: "merged" },
        ],
      })
    )
    expect(result.message).toBe("Checked 3 PRs: 2 trackings are on a merged or closed PR. 1 could not be checked.")
  })
})

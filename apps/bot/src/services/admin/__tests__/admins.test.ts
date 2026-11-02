const mockConsoleAdmin = { upsert: jest.fn() }
jest.mock("@/database/prisma", () => ({ prismaClient: { consoleAdmin: mockConsoleAdmin } }))
jest.mock("@/services/redis", () => ({ redisService: { setnx: jest.fn() } }))
jest.mock("@/utils/logger", () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }))

import { noteAdminSeen } from "@/services/admin/admins"
import { redisService } from "@/services/redis"

const setnx = redisService.setnx as jest.Mock

beforeEach(() => {
  setnx.mockReset().mockResolvedValue(true)
  mockConsoleAdmin.upsert.mockReset().mockResolvedValue({})
})

describe("noteAdminSeen", () => {
  it("records an admin's Slack account at most once a minute", async () => {
    setnx.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    await noteAdminSeen("a@x.com", "U1")
    await noteAdminSeen("a@x.com", "U1")
    expect(mockConsoleAdmin.upsert).toHaveBeenCalledTimes(1)
  })

  it("never throws, so it cannot fail the console request it rides on", async () => {
    mockConsoleAdmin.upsert.mockRejectedValue(new Error("db down"))
    await expect(noteAdminSeen("a@x.com", "U1")).resolves.toBeUndefined()
  })
})

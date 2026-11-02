const mockSlackUser = { upsert: jest.fn(), updateMany: jest.fn(), count: jest.fn() }
const mockUserActivity = { create: jest.fn(), deleteMany: jest.fn() }
jest.mock("@/database/prisma", () => ({
  prismaClient: { slackUser: mockSlackUser, userActivity: mockUserActivity },
}))
jest.mock("@/services/redis", () => ({ redisService: { setnx: jest.fn() } }))
jest.mock("@/utils/logger", () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }))

import type { WebClient } from "@slack/web-api"

import { redisService } from "@/services/redis"
import {
  kindOf,
  pruneUserActivity,
  recordActivity,
  seeUser,
  setWorkspaceTeamId,
  touchUser,
} from "@/services/slack-users"

const setnx = redisService.setnx as jest.Mock

beforeEach(() => {
  setnx.mockReset().mockResolvedValue(true)
  mockSlackUser.upsert.mockReset().mockResolvedValue({})
  mockSlackUser.updateMany.mockReset().mockResolvedValue({ count: 1 })
  mockSlackUser.count.mockReset().mockResolvedValue(1)
  mockUserActivity.create.mockReset().mockResolvedValue({})
  mockUserActivity.deleteMany.mockReset().mockResolvedValue({ count: 0 })
})

describe("kindOf", () => {
  it("reads a single- or multi-channel guest as a guest", () => {
    expect(kindOf({ team_id: "T1", is_restricted: true }, "T1")).toBe("GUEST")
    expect(kindOf({ team_id: "T1", is_ultra_restricted: true }, "T1")).toBe("GUEST")
  })

  it("reads someone from another team as external, even if their own team calls them a guest", () => {
    expect(kindOf({ team_id: "T2" }, "T1")).toBe("EXTERNAL")
    expect(kindOf({ team_id: "T2", is_restricted: true }, "T1")).toBe("EXTERNAL")
  })

  it("cannot tell another team apart before the workspace's own team id is known", () => {
    expect(kindOf({ team_id: "T2" }, null)).toBe("MEMBER")
  })

  it("reads everyone else as a full member", () => {
    expect(kindOf({ team_id: "T1" }, "T1")).toBe("MEMBER")
  })
})

describe("seeUser", () => {
  it("records the display name, avatar and kind Slack reports", async () => {
    const client = {
      users: {
        info: jest.fn().mockResolvedValue({
          user: {
            team_id: "T1",
            is_restricted: true,
            real_name: "Ana Real",
            profile: { display_name: "", image_72: "a.png" },
          },
        }),
      },
    } as unknown as WebClient
    setWorkspaceTeamId("T1")
    await seeUser(client, "U1")
    expect(mockSlackUser.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: { teamId: "T1", name: "Ana Real", avatarUrl: "a.png", kind: "GUEST" },
      })
    )
  })

  it("throws when Slack answers without a user, so the caller can refuse", async () => {
    const client = { users: { info: jest.fn().mockResolvedValue({}) } } as unknown as WebClient
    await expect(seeUser(client, "U1")).rejects.toThrow()
  })
})

describe("touchUser", () => {
  it("writes at most once a minute per person", async () => {
    setnx.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    await touchUser("U1")
    await touchUser("U1")
    expect(mockSlackUser.updateMany).toHaveBeenCalledTimes(1)
  })

  it("never throws when the database fails", async () => {
    mockSlackUser.updateMany.mockRejectedValue(new Error("db down"))
    await expect(touchUser("U1")).resolves.toBeUndefined()
  })
})

describe("recordActivity", () => {
  it("skips a person who was never recorded", async () => {
    mockSlackUser.count.mockResolvedValue(0)
    await recordActivity("U9", "TRACKED")
    expect(mockUserActivity.create).not.toHaveBeenCalled()
  })

  it("never throws when the write fails: the work it describes already happened", async () => {
    mockUserActivity.create.mockRejectedValue(new Error("db down"))
    await expect(recordActivity("U1", "REFUSED", { detail: "person_off" })).resolves.toBeUndefined()
  })
})

describe("pruneUserActivity", () => {
  it("deletes only what is older than 90 days", async () => {
    const now = Date.UTC(2026, 10, 2)
    await pruneUserActivity(now)
    expect(mockUserActivity.deleteMany).toHaveBeenCalledWith({
      where: { createdAt: { lt: new Date(Date.UTC(2026, 7, 4)) } },
    })
  })
})

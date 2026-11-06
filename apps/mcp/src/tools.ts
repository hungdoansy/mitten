import { PAGE_SIZES, PROVIDER_COLUMNS, SLACK_USER_KINDS, TRACKING_STATUSES } from "@mitten/wire"
import { z } from "zod"

import type { BotRequest } from "@/bot-api"

/**
 * What the MCP server offers: one tool per `/admin` route an assistant has a use for, each a
 * thin mapping from the tool's arguments to the request. The bot validates everything again, and
 * every write lands in the audit log under the configured admin, as a console click would.
 */

const page = {
  page: z.number().int().min(1).optional().describe("1-based page number"),
  size: z
    .union(PAGE_SIZES.map((size) => z.literal(size)) as [z.ZodLiteral<number>, z.ZodLiteral<number>])
    .optional()
    .describe(`Rows per page: ${PAGE_SIZES.join(", ")}`),
}

const slackUserId = z.string().regex(/^[UW][A-Z0-9]{2,}$/, "a Slack member ID such as U0123ABCD")
const channelId = z.string().regex(/^[CG][A-Z0-9]{2,}$/, "a Slack channel ID such as C0123ABCD")

export interface Tool<Shape extends z.ZodRawShape = z.ZodRawShape> {
  name: string
  title: string
  description: string
  input: Shape
  /** Changes something in mitten or Slack; offered only with MITTEN_MCP_WRITES=on. */
  writes: boolean
  request: (args: z.infer<z.ZodObject<Shape>>) => BotRequest
}

// Keeps each tool's `request` typed against its own `input`.
const tool = <Shape extends z.ZodRawShape>(definition: Tool<Shape>): Tool => definition as unknown as Tool

export const TOOLS: Tool[] = [
  tool({
    name: "status",
    title: "Status",
    description:
      "Whether mitten is paused, how many queue jobs failed, and how many channels and people wait for an admin.",
    input: {},
    writes: false,
    request: () => ({ method: "GET", path: "/status" }),
  }),
  tool({
    name: "overview",
    title: "Overview",
    description:
      "The console's home page: health checks, pause, failed jobs, PRs tracked, linked accounts, posts in the last 24 h, quiet PRs and the latest posts.",
    input: {},
    writes: false,
    request: () => ({ method: "GET", path: "/overview" }),
  }),
  tool({
    name: "health",
    title: "Health",
    description:
      "Postgres, Redis, each queue's waiting and failed jobs, and when each git host's webhook last arrived or was rejected.",
    input: {},
    writes: false,
    request: () => ({ method: "GET", path: "/health" }),
  }),
  tool({
    name: "setup",
    title: "Setup",
    description:
      "The setup checklist: the Slack scopes granted, each git host's webhooks arriving, and a first tracked PR.",
    input: {},
    writes: false,
    request: () => ({ method: "GET", path: "/setup" }),
  }),
  tool({
    name: "usage",
    title: "Usage",
    description: "Trackings per week, posts per day, and the top repositories and channels.",
    input: {},
    writes: false,
    request: () => ({ method: "GET", path: "/usage" }),
  }),
  tool({
    name: "list_trackings",
    title: "List tracked PRs",
    description: "Tracked PRs and MRs, newest first, with filters. Each row has the id other tools take.",
    input: {
      q: z.string().max(200).optional().describe("A PR link, `repo#12`, `group/project!12`, or words of the title"),
      provider: z.enum(PROVIDER_COLUMNS).optional(),
      channel: channelId.optional().describe("Only this Slack channel"),
      status: z.enum(TRACKING_STATUSES).optional(),
      quiet: z.boolean().optional().describe("Only PRs with no event for two weeks"),
      stale: z.boolean().optional().describe("Only PRs the last check found merged or closed while still tracked"),
      startedBy: slackUserId.optional().describe("Only PRs this person started tracking"),
      ...page,
    },
    writes: false,
    request: ({ quiet, stale, ...query }) => ({
      method: "GET",
      path: "/trackings",
      query: { ...query, quiet: quiet ? "1" : undefined, stale: stale ? "1" : undefined },
    }),
  }),
  tool({
    name: "get_tracking",
    title: "Tracked PR",
    description: "One tracked PR: where it is tracked, who started it, and its timeline of posts.",
    input: { id: z.number().int().positive() },
    writes: false,
    request: ({ id }) => ({ method: "GET", path: `/trackings/${id}` }),
  }),
  tool({
    name: "list_channels",
    title: "List channels",
    description: "Channels mitten has been in, whether it is on in each, and which wait for an admin.",
    input: {
      status: z.enum(["on", "off", "waiting"]).optional(),
      shared: z.boolean().optional().describe("Only channels shared with another organization"),
      q: z.string().max(200).optional().describe("Words of the channel name"),
      ...page,
    },
    writes: false,
    request: ({ shared, ...query }) => ({
      method: "GET",
      path: "/channels",
      query: { ...query, shared: shared ? "1" : undefined },
    }),
  }),
  tool({
    name: "list_users",
    title: "List people",
    description: "People who have used mitten, their kind, and whether they may track.",
    input: {
      kind: z.enum(SLACK_USER_KINDS).optional(),
      tracking: z.enum(["on", "off"]).optional().describe("Whether they may track"),
      refused: z.boolean().optional().describe("Only people mitten turned away"),
      q: z.string().max(200).optional().describe("Words of their name"),
      ...page,
    },
    writes: false,
    request: ({ refused, ...query }) => ({
      method: "GET",
      path: "/users",
      query: { ...query, refused: refused ? "1" : undefined },
    }),
  }),
  tool({
    name: "get_user",
    title: "Person",
    description: "One person: their kind, whether they may track and why, and the PRs they started.",
    input: { id: slackUserId, ...page },
    writes: false,
    request: ({ id, ...query }) => ({ method: "GET", path: `/users/${id}`, query }),
  }),
  tool({
    name: "settings",
    title: "Access settings",
    description: "The defaults: mitten on in new and shared channels; who may track by kind. Includes the version.",
    input: {},
    writes: false,
    request: () => ({ method: "GET", path: "/settings" }),
  }),
  tool({
    name: "audit_log",
    title: "Audit log",
    description: "What admins did from the console or this server, newest first.",
    input: {
      action: z.string().max(40).optional().describe("One action, such as stop_tracking or pause"),
      actor: z.string().max(200).optional().describe("An admin's email"),
      outcome: z.enum(["ok", "failed"]).optional(),
      ...page,
    },
    writes: false,
    request: (query) => ({ method: "GET", path: "/audit", query }),
  }),

  tool({
    name: "stop_trackings",
    title: "Stop tracking PRs",
    description:
      "Stop tracking these PRs (ids from list_trackings). mitten posts one 🛑 confirmation per thread. Rows are kept.",
    input: { ids: z.array(z.number().int().positive()).min(1).max(500) },
    writes: true,
    request: ({ ids }) => ({ method: "POST", path: "/trackings/stop", body: { ids } }),
  }),
  tool({
    name: "pause",
    title: "Pause mitten",
    description: "Pause mitten for everyone: it drops webhooks and ignores Slack until resumed. Nothing is replayed.",
    input: {},
    writes: true,
    request: () => ({ method: "POST", path: "/pause" }),
  }),
  tool({
    name: "resume",
    title: "Resume mitten",
    description: "Resume a paused mitten. Events missed while paused are not replayed.",
    input: {},
    writes: true,
    request: () => ({ method: "POST", path: "/resume" }),
  }),
  tool({
    name: "set_channel",
    title: "Turn mitten on or off in a channel",
    description: "Turn mitten on or off in one channel it has been in.",
    input: { channelId, enabled: z.boolean() },
    writes: true,
    request: ({ channelId: id, enabled }) => ({ method: "POST", path: `/channels/${id}`, body: { enabled } }),
  }),
  tool({
    name: "set_user_tracking",
    title: "Let a person track, or not",
    description: "Whether one person may track PRs: true, false, or null to follow the default for their kind.",
    input: { slackUserId, mayTrack: z.boolean().nullable() },
    writes: true,
    request: ({ slackUserId: id, mayTrack }) => ({ method: "POST", path: `/users/${id}/tracking`, body: { mayTrack } }),
  }),
  tool({
    name: "retry_failed",
    title: "Retry failed jobs",
    description: "Retry every failed job in one queue (queue names come from the health tool).",
    input: { queue: z.string().regex(/^[a-z0-9-]+$/i, "a queue name from the health tool") },
    writes: true,
    request: ({ queue }) => ({ method: "POST", path: `/queues/${queue}/retry` }),
  }),
]

/** The tools this server offers: reads always, writes only when turned on. */
export function toolsFor(writes: boolean): Tool[] {
  return TOOLS.filter((tool) => writes || !tool.writes)
}

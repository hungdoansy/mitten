import type { PauseState } from "@mitten/wire"

import { prismaClient } from "@/database/prisma"
import { logger } from "@/utils/logger"

/** The single `bot_pause` row's id. */
const PAUSE_ROW = 1

/**
 * How long a read is reused. Webhooks and Slack events check on every call, so a pause takes
 * effect on every replica within this long; work already past its check finishes.
 */
const CACHE_MS = 5_000

/**
 * The console's pause switch: the `bot_pause` row, present while paused.
 *
 * While paused, the bot answers the console and `/health` and nothing else: webhooks are
 * acknowledged and dropped, queued posts and reactions are dropped, Slack commands and shortcuts
 * get `PAUSED_TEXT` (`@/constants`), and pasted links and mentions are ignored. Dropped, not held: resuming must
 * not flood every thread with a backlog.
 *
 * No lock: pause upserts the row and resume deletes it, so both are idempotent and two admins
 * clicking at once cannot interleave into a state neither asked for. There is no toggle, which
 * would be a read-then-write.
 */
export class PauseService {
  private static instance: PauseService
  private cached: { state: PauseState | null; at: number } | null = null

  private constructor() {}

  public static getInstance(): PauseService {
    PauseService.instance ??= new PauseService()
    return PauseService.instance
  }

  /** Who paused the bot and when, or null while it runs. Fails open: an unreadable row reads as running. */
  async state(now = Date.now()): Promise<PauseState | null> {
    if (this.cached && now - this.cached.at < CACHE_MS) return this.cached.state
    let state: PauseState | null = null
    try {
      const row = await prismaClient.botPause.findUnique({ where: { id: PAUSE_ROW } })
      state = row
        ? { byEmail: row.pausedByEmail, bySlackUserId: row.pausedBySlackUserId, at: row.createdAt.getTime() }
        : null
    } catch (error) {
      logger.warn("Could not read the pause switch; running", { error })
    }
    this.cached = { state, at: now }
    return state
  }

  async isPaused(): Promise<boolean> {
    return (await this.state()) !== null
  }

  /** Pausing a paused bot keeps who paused it first. Throws when the write fails. */
  async pause(by: { email: string; slackUserId: string }, now = Date.now()): Promise<PauseState> {
    const row = await prismaClient.botPause.upsert({
      where: { id: PAUSE_ROW },
      create: { id: PAUSE_ROW, pausedByEmail: by.email, pausedBySlackUserId: by.slackUserId },
      update: {},
    })
    const state = { byEmail: row.pausedByEmail, bySlackUserId: row.pausedBySlackUserId, at: row.createdAt.getTime() }
    this.cached = { state, at: now }
    logger.info("Bot paused", { userId: by.slackUserId })
    return state
  }

  /** Resuming a running bot is a no-op. Throws when the write fails. */
  async resume(by: { slackUserId: string }, now = Date.now()): Promise<void> {
    await prismaClient.botPause.deleteMany({ where: { id: PAUSE_ROW } })
    this.cached = { state: null, at: now }
    logger.info("Bot resumed", { userId: by.slackUserId })
  }
}

export const pauseService = PauseService.getInstance()

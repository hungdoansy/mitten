import { prismaClient } from "@/database/prisma"
import { redisService } from "@/services/redis"
import { logger } from "@/utils/logger"

/** An admin's Slack account is re-recorded at most this often. */
const SEEN_EVERY_SECONDS = 60

/**
 * Records which Slack account a console admin signs in with, from a verified `/admin` token. This
 * is how mitten knows whom to DM about approvals: the console's admin list holds only emails.
 * Best effort; never throws, so it can never fail the request it rides on.
 */
export async function noteAdminSeen(email: string, slackUserId: string, now = new Date()): Promise<void> {
  try {
    if (!(await redisService.setnx(`console_admin_seen:${email}`, "1", SEEN_EVERY_SECONDS))) return
    await prismaClient.consoleAdmin.upsert({
      where: { email },
      create: { email, slackUserId, lastSeenAt: now },
      update: { slackUserId, lastSeenAt: now },
    })
  } catch (error) {
    logger.warn("Could not record a console admin's Slack account", { error, slackUserId })
  }
}

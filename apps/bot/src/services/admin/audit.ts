import type { AuditAction, AuditList } from "@mitten/wire"
import type { Prisma } from "@mitten/db"

import { prismaClient } from "@/database/prisma"
import { logger } from "@/utils/logger"

/** The admin a console request acts for, from its verified token. */
export interface AdminActor {
  slackUserId: string
  email: string
}

export interface AuditFilter {
  action: AuditAction | null
  actor: string | null
  outcome: "ok" | "failed" | null
  page: number
  size: number
}

/** `GET /admin/audit`: what admins did from the console, newest first. */
export async function listAudit(filter: AuditFilter): Promise<AuditList> {
  const { action, actor, outcome, page, size } = filter
  const where: Prisma.ConsoleAuditEntryWhereInput = {
    ...(action ? { action } : {}),
    ...(actor ? { actorEmail: actor } : {}),
    ...(outcome ? { ok: outcome === "ok" } : {}),
  }

  const [total, entries, actors] = await Promise.all([
    prismaClient.consoleAuditEntry.count({ where }),
    prismaClient.consoleAuditEntry.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * size,
      take: size,
    }),
    prismaClient.consoleAuditEntry.findMany({
      distinct: ["actorEmail"],
      select: { actorEmail: true },
      orderBy: { actorEmail: "asc" },
      take: 200,
    }),
  ])

  return {
    total,
    page,
    size,
    rows: entries.map(({ id, actorEmail, action, target, ok, message, createdAt }) => ({
      id,
      actorEmail,
      action,
      target,
      ok,
      message,
      createdAt: createdAt.getTime(),
    })),
    actors: actors.map((row) => row.actorEmail),
  }
}

/**
 * One row in the audit log for an action taken from the console. A failure to write it is logged
 * and swallowed: the action already happened, and the admin is owed its result either way.
 */
export async function recordAudit(
  actor: AdminActor,
  entry: { action: AuditAction; target: string; ok: boolean; message: string }
): Promise<void> {
  try {
    await prismaClient.consoleAuditEntry.create({
      data: { actorEmail: actor.email, actorSlackUserId: actor.slackUserId, ...entry },
    })
  } catch (error) {
    logger.error("Could not write the console audit entry", { error, action: entry.action })
  }
}

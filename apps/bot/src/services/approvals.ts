import { config } from "@/config"
import { PERSON_ON_TEXT } from "@/constants"
import { prismaClient } from "@/database/prisma"
import { accessSettings } from "@/services/access-settings"
import { pauseService } from "@/services/pause"
import { redisService } from "@/services/redis"
import { slackSender } from "@/services/slack/sender"
import { logger } from "@/utils/logger"
import { escapeMrkdwn } from "@/utils/slack"

/**
 * DMs about access. Each goes straight through the sender, not a channel outbox: it is a message
 * to a person, not a post in a channel. A DM that cannot be sent is logged and dropped; it never
 * fails what caused it.
 */

const keyOf = {
  /** Present once admins were told about a subject; cleared when an admin turns it on. */
  told: (subject: string) => `approval_dm:${subject}`,
}

export type ApprovalSubject =
  | { kind: "channel"; channelId: string; name: string | null; isPrivate: boolean; why: "joined" | "shared" }
  | { kind: "person"; slackUserId: string; name: string | null; userKind: "GUEST" | "EXTERNAL" }

const subjectKey = (subject: ApprovalSubject) =>
  subject.kind === "channel" ? `channel:${subject.channelId}` : `user:${subject.slackUserId}`

function link(path: string): string {
  const base = config.console.url
  return base ? `<${base}${path}|Review it in the mitten console>` : "Review it in the mitten console."
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** The DM text for a subject; pure, for tests. */
export function approvalText(subject: ApprovalSubject): string {
  if (subject.kind === "channel") {
    // Slack renders the link as the channel's name, clickable; an admin outside a private channel
    // sees only "private channel", so the text says which kind it is either way.
    const ref = subject.name ? `<#${subject.channelId}|${escapeMrkdwn(subject.name)}>` : `<#${subject.channelId}>`
    const channel = `${subject.isPrivate ? "the private channel" : "the public channel"} ${ref}`
    const what =
      subject.why === "shared"
        ? `${capitalize(channel)} is now shared with another organization, so mitten turned itself off there until an admin turns it back on.`
        : `mitten was invited to ${channel} and is waiting for an admin to turn it on.`
    return `${what} ${link("/channels?status=waiting")}`
  }
  const who = subject.name ? escapeMrkdwn(subject.name) : "Someone"
  const kind = subject.userKind === "GUEST" ? "a guest" : "from another organization"
  return `${who} (${kind}) tried to track a PR and was refused. ${link(`/users/${subject.slackUserId}`)}`
}

/**
 * Tells every console admin mitten knows the Slack account of, and who is still on
 * `CONSOLE_ADMIN_EMAILS`, that something waits for them: once per channel or person, until an
 * admin turns it on. Off when the console's setting is off, and silent while mitten is paused
 * (the console's sidebar still counts what waits). Never throws.
 */
export async function notifyAdmins(subject: ApprovalSubject): Promise<void> {
  try {
    if (!(await accessSettings.get()).dmAdminsOnApproval) return
    if (await pauseService.isPaused()) return
    const emails = config.console.adminEmails
    if (emails.length === 0) return
    if (!(await redisService.setnx(keyOf.told(subjectKey(subject)), "1"))) return

    const admins = await prismaClient.consoleAdmin.findMany({ where: { email: { in: emails } } })
    const text = approvalText(subject)
    for (const admin of admins) await dm(admin.slackUserId, text)
    logger.info("Told admins about an approval", { approvalSubject: subjectKey(subject), adminCount: admins.length })
  } catch (error) {
    logger.warn("Could not tell admins about an approval", { error, approvalSubject: subjectKey(subject) })
  }
}

/** An admin turned it on: the next time it waits, admins hear about it again. Never throws. */
export async function approvalSettled(
  subject: { kind: "channel"; channelId: string } | { kind: "person"; slackUserId: string }
) {
  const key = subject.kind === "channel" ? `channel:${subject.channelId}` : `user:${subject.slackUserId}`
  await redisService.del(keyOf.told(key))
}

/** Tells a person refused earlier that they can track now. Never throws. */
export async function tellPersonTurnedOn(slackUserId: string): Promise<void> {
  await dm(slackUserId, PERSON_ON_TEXT)
}

async function dm(slackUserId: string, text: string): Promise<void> {
  try {
    const channel = await slackSender.openDm(slackUserId)
    if (channel) await slackSender.post({ channel, text, unfurl_links: false })
  } catch (error) {
    logger.warn("Could not send a DM", { error, slackUserId })
  }
}

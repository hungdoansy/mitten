import { prismaClient } from "@/database/prisma"
import { type ProviderKind, providerColumn } from "@/providers/types"
import { logger } from "@/utils/logger"

export interface DeliveryRecord {
  provider: ProviderKind
  deliveryId: string
  trackingId: number
  eventType: string
  providerEventId: string
  channelId: string
  threadTs?: string
  outcome: { status: "DELIVERED"; slackMessageTs?: string } | { status: "FAILED"; errorMessage: string }
}

/**
 * One row per send in `message_deliveries`: the admin console's thread timeline and delivery
 * counts read it. A failed attempt bumps `retry_count`; the attempt that finally posts flips the
 * row to DELIVERED and clears the error.
 *
 * Never throws. The record describes a send, it does not gate one: idempotency rests on the
 * delivered marker in Redis, so a Postgres hiccup here costs a timeline row, not a post.
 */
export async function recordDelivery(record: DeliveryRecord): Promise<void> {
  const { outcome } = record
  const delivered = outcome.status === "DELIVERED"
  const result = {
    deliveryStatus: outcome.status,
    slackMessageTs: delivered ? (outcome.slackMessageTs ?? null) : null,
    errorMessage: delivered ? null : outcome.errorMessage,
  }

  try {
    await prismaClient.messageDelivery.upsert({
      where: {
        provider_deliveryId_trackingId: {
          provider: providerColumn(record.provider),
          deliveryId: record.deliveryId,
          trackingId: record.trackingId,
        },
      },
      create: {
        provider: providerColumn(record.provider),
        deliveryId: record.deliveryId,
        trackingId: record.trackingId,
        eventType: record.eventType,
        providerEventId: record.providerEventId,
        channelId: record.channelId,
        threadTs: record.threadTs ?? null,
        ...result,
      },
      update: delivered ? result : { ...result, retryCount: { increment: 1 } },
    })
  } catch (error) {
    logger.warn("Could not record a delivery", {
      error,
      deliveryId: record.deliveryId,
      trackingId: record.trackingId,
    })
  }
}

/** The tracking id inside a send's message key, `{provider}:{deliveryId}:{channelId}:{trackingId}`. */
export function trackingIdFromMessageKey(messageKey: string | undefined): number | null {
  const id = Number(messageKey?.split(":").pop())
  return Number.isInteger(id) && id > 0 ? id : null
}

import crypto from "node:crypto"

import { prismaClient } from "@/database/prisma"
import { adapterFor, enabledAdapters } from "@/providers/registry"
import { type ProviderKind, providerColumn, providerKind, providerName } from "@/providers/types"
import { redisService } from "@/services/redis"
import type * as SlackModule from "@/services/slack"
import { decryptToken, encryptToken } from "@/utils/crypto"
import { logger } from "@/utils/logger"

/**
 * Account linking for every provider whose adapter offers OAuth. The adapter knows its host's
 * flow; this owns the parts that are the same everywhere — the single-use state, the stored
 * link, and unlinking.
 */

const OAUTH_STATE_TTL_SECONDS = 600 // 10 minutes

export type UnlinkResult = "revoked" | "already_disconnected" | "failed"

export interface LinkedAccount {
  provider: ProviderKind
  username: string
  createdAt: Date
}

/** Enabled providers that can link accounts, in registry order. */
export function linkableProviders(): ProviderKind[] {
  return enabledAdapters()
    .filter((adapter) => adapter.oauth)
    .map((adapter) => adapter.kind)
}

/** Prisma raises P2025 when the row a write targets no longer exists. */
function isRecordNotFound(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2025"
}

/**
 * The authorize URL that links `slackUserId` on `kind`, or null when that provider is off or
 * has no OAuth. The `state` is a random single-use nonce bound to the user in Redis, never the
 * raw Slack user id — the callback trusts the stored binding, so a forged state cannot link
 * someone else's account.
 */
export async function startLink(kind: ProviderKind, slackUserId: string): Promise<string | null> {
  const oauth = adapterFor(kind)?.oauth
  if (!oauth) return null

  const nonce = crypto.randomBytes(32).toString("hex")
  const stored = await redisService.set(
    `oauth_state:${nonce}`,
    JSON.stringify({ slackUserId, provider: kind }),
    OAUTH_STATE_TTL_SECONDS
  )
  // Fail closed: a link built on an unpersisted state could never complete.
  if (!stored) throw new Error("Failed to persist OAuth state")
  return oauth.authorizeUrl(nonce)
}

/**
 * Consume a state nonce (atomic, single use) and return who it was minted for. Null for an
 * unknown, expired or replayed nonce, or one minted for a different provider's callback. A
 * Redis outage throws, so the callback fails closed.
 */
export async function consumeOAuthState(nonce: string, kind: ProviderKind): Promise<string | null> {
  const raw = await redisService.getDelStrict(`oauth_state:${nonce}`)
  if (!raw) return null
  try {
    const state = JSON.parse(raw) as { slackUserId?: unknown; provider?: unknown }
    return state.provider === kind && typeof state.slackUserId === "string" ? state.slackUserId : null
  } catch {
    return null
  }
}

/**
 * Finish a link: exchange the code, then store or refresh the user's link for this provider
 * and host. Returns the linked username; throws when the exchange or the write fails.
 */
export async function completeLink(kind: ProviderKind, code: string, slackUserId: string): Promise<string> {
  const adapter = adapterFor(kind)
  if (!adapter?.oauth) throw new Error(`Linking is not configured for ${providerName(kind)}`)

  const identity = await adapter.oauth.exchange(code)
  const slackTeamId = await slackTeamOf(slackUserId)
  const linked = {
    providerUserId: identity.providerUserId,
    username: identity.username,
    avatarUrl: identity.avatarUrl ?? null,
    accessToken: encryptToken(identity.accessToken),
  }

  await prismaClient.accountLink.upsert({
    where: { slackUserId_provider_host: { slackUserId, provider: providerColumn(kind), host: adapter.host } },
    update: linked,
    create: { slackUserId, slackTeamId, provider: providerColumn(kind), host: adapter.host, ...linked },
  })

  logger.info("Account linked", { slackUserId, provider: kind, providerUsername: identity.username })
  return identity.username
}

/**
 * Unlink `kind` for a Slack user: revoke the token at the host (best effort — the host being
 * unreachable must not block the local disconnect), then delete the row.
 */
export async function unlink(kind: ProviderKind, slackUserId: string): Promise<UnlinkResult> {
  const adapter = adapterFor(kind)
  if (!adapter) return "already_disconnected"
  const where = { slackUserId_provider_host: { slackUserId, provider: providerColumn(kind), host: adapter.host } }

  try {
    const link = await prismaClient.accountLink.findUnique({ where })
    if (!link) return "already_disconnected"

    if (adapter.oauth) {
      try {
        await adapter.oauth.revoke(decryptToken(link.accessToken))
      } catch (error) {
        logger.warn("Failed to revoke a token at the host", { error, slackUserId, provider: kind })
      }
    }

    await prismaClient.accountLink.delete({ where })
    logger.info("Account unlinked", { slackUserId, provider: kind, providerUsername: link.username })
    return "revoked"
  } catch (error) {
    // A double click deletes the row first; the second delete then finds nothing to remove.
    if (isRecordNotFound(error)) return "already_disconnected"
    logger.error("Error unlinking account", { error, slackUserId, provider: kind })
    return "failed"
  }
}

/** A Slack user's links on the providers this deployment runs, keyed by provider. */
export async function linkedAccounts(slackUserId: string): Promise<Map<ProviderKind, LinkedAccount>> {
  const hosts = new Map(enabledAdapters().map((adapter) => [adapter.kind, adapter.host]))
  const rows = await prismaClient.accountLink.findMany({
    where: { slackUserId },
    select: { provider: true, host: true, username: true, createdAt: true },
  })
  const accounts = new Map<ProviderKind, LinkedAccount>()
  for (const row of rows) {
    const kind = providerKind(row.provider)
    // A link on a host this deployment no longer serves is not a link here.
    if (hosts.get(kind) === row.host)
      accounts.set(kind, { provider: kind, username: row.username, createdAt: row.createdAt })
  }
  return accounts
}

/** The workspace a user belongs to, for the link row. "unknown" when Slack cannot say. */
async function slackTeamOf(slackUserId: string): Promise<string> {
  try {
    // Lazy: the Slack service loads the handler modules, which import this module back.
    const { slackService } = require("@/services/slack") as typeof SlackModule
    const { user } = await slackService.getClient().users.info({ user: slackUserId })
    return user?.team_id || "unknown"
  } catch (error) {
    logger.warn("Could not read the Slack user's team", { error, slackUserId })
    return "unknown"
  }
}

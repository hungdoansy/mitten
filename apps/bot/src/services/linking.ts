import crypto from "node:crypto"

import { prismaClient } from "@/database/prisma"
import { adapterFor, enabledAdapters } from "@/providers/registry"
import { type ProviderKind, providerColumn, providerKind, providerName } from "@/providers/types"
import { redisService } from "@/services/redis"
import type * as SlackModule from "@/services/slack"
import { noteUser, recordActivity } from "@/services/slack-users"
import { slackSender } from "@/services/slack/sender"
import { decryptToken, encryptToken } from "@/utils/crypto"
import { logger } from "@/utils/logger"

/**
 * Account linking for every provider whose adapter offers OAuth. The adapter knows its host's
 * flow; this owns the parts that are the same everywhere — the single-use state, the stored
 * link, and unlinking.
 */

const OAUTH_STATE_TTL_SECONDS = 600 // 10 minutes

/** Written when a link starts and taken back once by its callback, so both read it from here. */
const stateKey = (nonce: string) => `oauth_state:${nonce}`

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
    stateKey(nonce),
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
  const raw = await redisService.getDelStrict(stateKey(nonce))
  if (!raw) return null
  try {
    const state = JSON.parse(raw) as { slackUserId?: unknown; provider?: unknown }
    return state.provider === kind && typeof state.slackUserId === "string" ? state.slackUserId : null
  } catch {
    return null
  }
}

/** What the confirm page shows: who the host says authorized, and the Slack user it would link to. */
export interface PendingLink {
  pendingId: string
  username: string
  slackUserId: string
  slackName: string | null
}

interface StoredPending {
  provider: ProviderKind
  slackUserId: string
  providerUserId: string
  username: string
  avatarUrl: string | null
  /** Encrypted, like the stored link's. */
  accessToken: string
}

const pendingKey = (pendingId: string) => `link_pending:${pendingId}`

/**
 * Step one of finishing a link: exchange the code and hold the identity, unsaved, until the person
 * in the browser confirms it. The state proves only who *started* the link, not who finished it,
 * so without this step anyone could send their own authorize URL to a colleague and, on one click,
 * link the colleague's account to their own Slack user: the colleague's comments would then post
 * under the sender's Slack name, and their mentions tag the sender. The confirm page names the
 * Slack user, so the colleague sees it is not them. Throws when the exchange or Redis fails.
 */
export async function beginLink(kind: ProviderKind, code: string, slackUserId: string): Promise<PendingLink> {
  const adapter = adapterFor(kind)
  if (!adapter?.oauth) throw new Error(`Linking is not configured for ${providerName(kind)}`)

  const identity = await adapter.oauth.exchange(code)
  const pendingId = crypto.randomBytes(32).toString("hex")
  const pending: StoredPending = {
    provider: kind,
    slackUserId,
    providerUserId: identity.providerUserId,
    username: identity.username,
    avatarUrl: identity.avatarUrl ?? null,
    accessToken: encryptToken(identity.accessToken),
  }
  const stored = await redisService.set(pendingKey(pendingId), JSON.stringify(pending), OAUTH_STATE_TTL_SECONDS)
  if (!stored) throw new Error("Failed to persist the pending link")
  return { pendingId, username: identity.username, slackUserId, slackName: await slackNameOf(slackUserId) }
}

/** Take a pending link (atomic, single use); null when unknown, expired, used or another provider's. */
async function takePending(kind: ProviderKind, pendingId: string): Promise<StoredPending | null> {
  if (!/^[0-9a-f]{64}$/.test(pendingId)) return null
  const raw = await redisService.getDelStrict(pendingKey(pendingId))
  if (!raw) return null
  try {
    const pending = JSON.parse(raw) as StoredPending
    return pending.provider === kind ? pending : null
  } catch {
    return null
  }
}

/**
 * Step two: the person confirmed, so store or refresh the link. The OAuth round trip they just
 * finished proves they control the host account, so a link someone else holds for that account is
 * replaced: whoever squatted it by the trick above cannot keep its owner from linking. Null when
 * the pending link is unknown, expired or already used; throws when the write fails.
 */
export async function confirmLink(
  kind: ProviderKind,
  pendingId: string
): Promise<{ slackUserId: string; username: string } | null> {
  const adapter = adapterFor(kind)
  if (!adapter) return null
  const pending = await takePending(kind, pendingId)
  if (!pending) return null

  const { slackUserId } = pending
  const slackTeamId = await slackTeamOf(slackUserId)
  const provider = providerColumn(kind)
  const linked = {
    providerUserId: pending.providerUserId,
    username: pending.username,
    avatarUrl: pending.avatarUrl,
    accessToken: pending.accessToken,
  }

  const [replaced] = await prismaClient.$transaction([
    prismaClient.accountLink.deleteMany({
      where: { provider, host: adapter.host, providerUserId: pending.providerUserId, NOT: { slackUserId } },
    }),
    prismaClient.accountLink.upsert({
      where: { slackUserId_provider_host: { slackUserId, provider, host: adapter.host } },
      update: linked,
      create: { slackUserId, slackTeamId, provider, host: adapter.host, ...linked },
    }),
  ])
  if (replaced.count > 0) {
    logger.warn("Account link moved from another Slack user", { slackUserId, provider: kind, replaced: replaced.count })
  }

  logger.info("Account linked", { slackUserId, provider: kind, providerUsername: pending.username })
  await noteUser(slackSender.getClient(), slackUserId, "LINKED", { detail: kind })
  return { slackUserId, username: pending.username }
}

/** The person declined: drop the pending link and revoke its token at the host, best effort. */
export async function cancelLink(kind: ProviderKind, pendingId: string): Promise<void> {
  const pending = await takePending(kind, pendingId)
  const oauth = adapterFor(kind)?.oauth
  if (!pending || !oauth) return
  try {
    await oauth.revoke(decryptToken(pending.accessToken))
  } catch (error) {
    logger.warn("Failed to revoke a declined link's token", { error, provider: kind })
  }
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
    await recordActivity(slackUserId, "UNLINKED", { detail: kind })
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

/** A Slack user's name as their workspace shows it, for the confirm page. Null when Slack cannot say. */
async function slackNameOf(slackUserId: string): Promise<string | null> {
  try {
    // Lazy: the Slack service loads the handler modules, which import this module back.
    const { slackService } = require("@/services/slack") as typeof SlackModule
    const { user } = await slackService.getClient().users.info({ user: slackUserId })
    return user?.profile?.display_name || user?.real_name || user?.name || null
  } catch (error) {
    logger.warn("Could not read the Slack user's name", { error, slackUserId })
    return null
  }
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

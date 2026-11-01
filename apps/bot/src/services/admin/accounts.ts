import type { AccountList, Provider } from "@mitten/wire"
import type { Prisma } from "@mitten/db"

import { prismaClient } from "@/database/prisma"
import { MAX_NAME_LOOKUPS, resolveUsers, usersNamed } from "@/services/admin/slack-lookup"

export interface AccountFilter {
  query: string | null
  provider: Provider | null
  page: number
  size: number
}

/** `GET /admin/accounts`: who linked which git account. Never the token, not even encrypted. */
export async function listAccounts(filter: AccountFilter): Promise<AccountList> {
  const { query, provider, page, size } = filter
  const where: Prisma.AccountLinkWhereInput = {
    ...(provider ? { provider } : {}),
    ...(query ? await queryMatch(query) : {}),
  }

  const [total, links] = await Promise.all([
    prismaClient.accountLink.count({ where }),
    prismaClient.accountLink.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * size,
      take: size,
      select: {
        id: true,
        slackUserId: true,
        provider: true,
        host: true,
        username: true,
        avatarUrl: true,
        createdAt: true,
      },
    }),
  ])
  const people = await resolveUsers(links.map((link) => link.slackUserId))

  return {
    total,
    page,
    size,
    rows: links.map((link) => ({
      ...link,
      person: people.byId.get(link.slackUserId) ?? null,
      createdAt: link.createdAt.getTime(),
    })),
    slackUnavailable: people.unavailable,
  }
}

/** The search box's condition: the git username, or the Slack member by name or id. */
async function queryMatch(query: string): Promise<Prisma.AccountLinkWhereInput> {
  // Only ids are stored, so a name means asking Slack about each distinct linked member.
  const members = await prismaClient.accountLink.findMany({
    distinct: ["slackUserId"],
    select: { slackUserId: true },
    take: MAX_NAME_LOOKUPS,
  })
  const named = await usersNamed(
    members.map((row) => row.slackUserId),
    query
  )
  return {
    OR: [
      { username: { contains: query.replace(/^@/, ""), mode: "insensitive" } },
      { slackUserId: { in: [...named, query.toUpperCase()] } },
    ],
  }
}

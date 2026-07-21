import { prisma } from '@/lib/prisma';

function toRecentWindowDate(recentWindow?: '1h' | '24h' | '7d' | '30d') {
  if (!recentWindow) {
    return undefined;
  }

  const now = Date.now();
  const ms = recentWindow === '1h'
    ? 60 * 60 * 1000
    : recentWindow === '24h'
      ? 24 * 60 * 60 * 1000
      : recentWindow === '7d'
        ? 7 * 24 * 60 * 60 * 1000
        : 30 * 24 * 60 * 60 * 1000;

  return new Date(now - ms);
}

export async function searchAdminUsersByEmail(emailQuery: string) {
  const normalized = emailQuery.trim().toLowerCase();

  if (!normalized) {
    return [];
  }

  return prisma.user.findMany({
    where: {
      email: {
        contains: normalized,
        mode: 'insensitive',
      },
    },
    orderBy: { email: 'asc' },
    take: 10,
    select: {
      id: true,
      email: true,
      name: true,
      walletAccount: {
        select: {
          id: true,
          currentBalanceCredits: true,
        },
      },
    },
  });
}

export async function listAdminAuctions(input?: {
  query?: string;
  status?: 'DRAFT' | 'SCHEDULED' | 'LIVE' | 'ENDED' | 'FINALIZED' | 'CANCELLED';
}) {
  const normalizedQuery = input?.query?.trim();
  const status = input?.status;

  return prisma.auction.findMany({
    where: {
      ...(status ? { status } : {}),
      ...(normalizedQuery
        ? {
            OR: [
              { title: { contains: normalizedQuery, mode: 'insensitive' } },
              { slug: { contains: normalizedQuery, mode: 'insensitive' } },
              ...(normalizedQuery.length >= 8 ? [{ id: { equals: normalizedQuery } }] : []),
            ],
          }
        : {}),
    },
    orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
    select: {
      id: true,
      slug: true,
      title: true,
      status: true,
      currentPriceCents: true,
      startPriceCents: true,
      retailPriceCents: true,
      totalBids: true,
      scheduledStartAt: true,
      startedAt: true,
      endsAt: true,
      endedAt: true,
      finalizedAt: true,
      updatedAt: true,
    },
  });
}

export async function getAdminAuctionById(id: string) {
  return prisma.auction.findUnique({
    where: { id },
    select: {
      id: true,
      slug: true,
      title: true,
      description: true,
      imageUrl: true,
      status: true,
      retailPriceCents: true,
      startPriceCents: true,
      currentPriceCents: true,
      bidCostCredits: true,
      priceIncrementCents: true,
      extensionWindowSeconds: true,
      extensionSeconds: true,
      totalBids: true,
      scheduledStartAt: true,
      startedAt: true,
      endsAt: true,
      endedAt: true,
      finalizedAt: true,
      currentLeaderUserId: true,
      winnerUserId: true,
      createdByUser: {
        select: {
          id: true,
          email: true,
          name: true,
        },
      },
      createdAt: true,
      updatedAt: true,
    },
  });
}

export async function getAdminUserContextById(id: string) {
  return prisma.user.findUnique({
    where: { id },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      status: true,
      createdAt: true,
      updatedAt: true,
      walletAccount: {
        select: {
          id: true,
          currentBalanceCredits: true,
          version: true,
          updatedAt: true,
          ledgerEntries: {
            orderBy: { createdAt: 'desc' },
            take: 20,
            select: {
              id: true,
              entryType: true,
              reasonCode: true,
              amountCredits: true,
              balanceBeforeCredits: true,
              balanceAfterCredits: true,
              referenceType: true,
              referenceId: true,
              auctionId: true,
              createdByUserId: true,
              note: true,
              createdAt: true,
            },
          },
        },
      },
    },
  });
}

export async function listAdminAuditLogs(input?: {
  targetId?: string;
  targetType?: 'AUCTION' | 'WALLET' | 'USER';
  adminUserId?: string;
  actorQuery?: string;
  targetQuery?: string;
  action?: 'AUCTION_CREATE' | 'AUCTION_UPDATE' | 'AUCTION_START' | 'AUCTION_END' | 'CREDIT_ADJUST';
  recentWindow?: '1h' | '24h' | '7d' | '30d';
  limit?: number;
}) {
  const limit = Math.min(Math.max(input?.limit ?? 50, 1), 200);
  const actorQuery = input?.actorQuery?.trim();
  const targetQuery = input?.targetQuery?.trim();
  const since = toRecentWindowDate(input?.recentWindow);

  return prisma.adminAuditLog.findMany({
    where: {
      targetId: input?.targetId,
      targetType: input?.targetType,
      adminUserId: input?.adminUserId,
      action: input?.action,
      ...(since ? { createdAt: { gte: since } } : {}),
      ...(actorQuery
        ? {
            adminUser: {
              OR: [
                { email: { contains: actorQuery, mode: 'insensitive' } },
                { name: { contains: actorQuery, mode: 'insensitive' } },
              ],
            },
          }
        : {}),
      ...(targetQuery
        ? {
            OR: [
              { targetId: { contains: targetQuery } },
              ...(targetQuery.toUpperCase() === 'AUCTION' || targetQuery.toUpperCase() === 'WALLET' || targetQuery.toUpperCase() === 'USER'
                ? [{ targetType: targetQuery.toUpperCase() as 'AUCTION' | 'WALLET' | 'USER' }]
                : []),
            ],
          }
        : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: limit,
    select: {
      id: true,
      action: true,
      targetType: true,
      targetId: true,
      reason: true,
      beforeData: true,
      afterData: true,
      idempotencyKeyId: true,
      createdAt: true,
      adminUser: {
        select: {
          id: true,
          email: true,
          name: true,
        },
      },
    },
  });
}

import { Prisma } from '@prisma/client';

import { prisma } from '@/lib/prisma';
import { writeAdminAuditLog } from '@/server/audit/service';
import {
  ConflictAppError,
  ForbiddenAppError,
  NotFoundAppError,
  ValidationAppError,
} from '@/server/shared/errors';

type FinalizableAuctionRow = {
  id: string;
  slug: string;
  title: string;
  description: string;
  image_url: string | null;
  retail_price_cents: number;
  start_price_cents: number;
  current_price_cents: number;
  bid_cost_credits: number;
  price_increment_cents: number;
  extension_window_seconds: number;
  extension_seconds: number;
  status: 'LIVE' | 'ENDED' | 'FINALIZED' | 'CANCELLED' | 'DRAFT' | 'SCHEDULED';
  scheduled_start_at: Date | null;
  started_at: Date | null;
  ends_at: Date | null;
  ended_at: Date | null;
  finalized_at: Date | null;
  current_leader_user_id: string | null;
  winner_user_id: string | null;
  total_bids: number;
  last_bid_at: Date | null;
  version: number;
  created_by_user_id: string;
  created_at: Date;
  updated_at: Date;
};

type StartAuctionInput = {
  auctionId: string;
  actorUserId: string;
};

type EndAuctionInput = {
  auctionId: string;
  actorUserId: string;
  reason: string;
};

type CancelAuctionInput = {
  auctionId: string;
  actorUserId: string;
  reason: string;
};

function toIsoStringOrNull(value: Date | null) {
  return value ? value.toISOString() : null;
}

function serializeAuctionRow(row: FinalizableAuctionRow) {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    imageUrl: row.image_url,
    retailPriceCents: row.retail_price_cents,
    startPriceCents: row.start_price_cents,
    currentPriceCents: row.current_price_cents,
    bidCostCredits: row.bid_cost_credits,
    priceIncrementCents: row.price_increment_cents,
    extensionWindowSeconds: row.extension_window_seconds,
    extensionSeconds: row.extension_seconds,
    status: row.status,
    scheduledStartAt: toIsoStringOrNull(row.scheduled_start_at),
    startedAt: toIsoStringOrNull(row.started_at),
    endsAt: toIsoStringOrNull(row.ends_at),
    endedAt: toIsoStringOrNull(row.ended_at),
    finalizedAt: toIsoStringOrNull(row.finalized_at),
    currentLeaderUserId: row.current_leader_user_id,
    winnerUserId: row.winner_user_id,
    totalBids: row.total_bids,
    lastBidAt: toIsoStringOrNull(row.last_bid_at),
    version: row.version,
    createdByUserId: row.created_by_user_id,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

async function requireAdminActor(tx: Prisma.TransactionClient, actorUserId: string) {
  const actor = await tx.user.findUnique({
    where: { id: actorUserId },
    select: { id: true, role: true, status: true },
  });

  if (!actor || actor.role !== 'ADMIN' || actor.status !== 'ACTIVE') {
    throw new ForbiddenAppError('Admin access required');
  }

  return actor;
}

async function lockAuctionRow(tx: Prisma.TransactionClient, auctionId: string) {
  const rows = await tx.$queryRaw<FinalizableAuctionRow[]>`
    SELECT
      id,
      slug,
      title,
      description,
      image_url,
      retail_price_cents,
      start_price_cents,
      current_price_cents,
      bid_cost_credits,
      price_increment_cents,
      extension_window_seconds,
      extension_seconds,
      status,
      scheduled_start_at,
      started_at,
      ends_at,
      ended_at,
      finalized_at,
      current_leader_user_id,
      winner_user_id,
      total_bids,
      last_bid_at,
      version,
      created_by_user_id,
      created_at,
      updated_at
    FROM auctions
    WHERE id = ${auctionId}
    FOR UPDATE
  `;

  return rows[0] ?? null;
}

export async function finalizeAuctionRowInTransaction(
  tx: Prisma.TransactionClient,
  auctionId: string,
  serverNow: Date,
) {
  const auction = await lockAuctionRow(tx, auctionId);

  if (!auction) {
    return null;
  }

  if (auction.status === 'FINALIZED' || auction.status === 'CANCELLED' || auction.status === 'DRAFT' || auction.status === 'SCHEDULED') {
    return null;
  }

  const due = auction.status === 'ENDED' || (auction.status === 'LIVE' && auction.ends_at && auction.ends_at.getTime() <= serverNow.getTime());

  if (!due) {
    return null;
  }

  const endedAt = auction.ended_at ?? auction.ends_at ?? serverNow;
  const finalizedAt = auction.finalized_at ?? serverNow;

  const updated = await tx.auction.update({
    where: { id: auctionId },
    data: {
      status: 'FINALIZED',
      endedAt,
      finalizedAt,
      winnerUserId: auction.current_leader_user_id,
      version: { increment: 1 },
    },
    select: {
      id: true,
      slug: true,
      status: true,
      winnerUserId: true,
      endedAt: true,
      finalizedAt: true,
      updatedAt: true,
      version: true,
    },
  });

  return updated;
}

export async function finalizeAuctionIfDue(auctionId: string) {
  return prisma.$transaction(
    async (tx) => {
      const serverNow = new Date();
      return finalizeAuctionRowInTransaction(tx, auctionId, serverNow);
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    },
  );
}

export async function finalizeDueAuctions(input?: { limit?: number }) {
  const limit = input?.limit ?? 50;
  const now = new Date();

  const candidates = await prisma.auction.findMany({
    where: {
      OR: [
        {
          status: 'LIVE',
          endsAt: { lte: now },
        },
        {
          status: 'ENDED',
        },
      ],
    },
    select: { id: true },
    take: limit,
    orderBy: { endsAt: 'asc' },
  });

  const finalizedIds: string[] = [];

  for (const candidate of candidates) {
    const finalized = await finalizeAuctionIfDue(candidate.id);

    if (finalized) {
      finalizedIds.push(finalized.id);
    }
  }

  return {
    processed: finalizedIds.length,
    finalizedIds,
  };
}

export async function startAuction(input: StartAuctionInput) {
  return prisma.$transaction(
    async (tx) => {
      await requireAdminActor(tx, input.actorUserId);

      const auction = await lockAuctionRow(tx, input.auctionId);

      if (!auction) {
        throw new NotFoundAppError('Auction not found');
      }

      if (auction.status !== 'DRAFT' && auction.status !== 'SCHEDULED') {
        throw new ConflictAppError('Only draft or scheduled auctions can be started');
      }

      if (auction.total_bids !== 0 || auction.current_leader_user_id || auction.winner_user_id || auction.last_bid_at) {
        throw new ConflictAppError('Auction state is inconsistent and cannot be started safely');
      }

      if (auction.started_at || auction.ended_at || auction.finalized_at) {
        throw new ConflictAppError('Auction has already entered a terminal lifecycle state');
      }

      const serverNow = new Date();

      if (!auction.ends_at) {
        throw new ValidationAppError('Auction must have endsAt set before it can go live');
      }

      if (auction.ends_at.getTime() <= serverNow.getTime()) {
        throw new ValidationAppError('Auction endsAt must still be in the future when starting');
      }

      const started = await tx.auction.update({
        where: { id: input.auctionId },
        data: {
          status: 'LIVE',
          scheduledStartAt: auction.scheduled_start_at ?? serverNow,
          startedAt: serverNow,
          currentPriceCents: auction.start_price_cents,
          currentLeaderUserId: null,
          winnerUserId: null,
          totalBids: 0,
          lastBidAt: null,
          version: { increment: 1 },
        },
        select: {
          id: true,
          slug: true,
          title: true,
          status: true,
          scheduledStartAt: true,
          startedAt: true,
          endsAt: true,
          currentPriceCents: true,
          totalBids: true,
          updatedAt: true,
          version: true,
        },
      });

      await writeAdminAuditLog({
        tx,
        adminUserId: input.actorUserId,
        action: 'AUCTION_START',
        targetType: 'AUCTION',
        targetId: started.id,
        beforeData: serializeAuctionRow(auction),
        afterData: {
          ...serializeAuctionRow({
            ...auction,
            status: 'LIVE',
            scheduled_start_at: started.scheduledStartAt,
            started_at: started.startedAt,
            current_price_cents: started.currentPriceCents,
            total_bids: started.totalBids,
            updated_at: started.updatedAt,
            version: started.version,
          }),
        },
      });

      return started;
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    },
  );
}

export async function endAuction(input: EndAuctionInput) {
  return prisma.$transaction(
    async (tx) => {
      await requireAdminActor(tx, input.actorUserId);

      const auction = await lockAuctionRow(tx, input.auctionId);

      if (!auction) {
        throw new NotFoundAppError('Auction not found');
      }

      if (auction.status !== 'LIVE') {
        throw new ConflictAppError('Only live auctions can be ended manually');
      }

      const serverNow = new Date();

      await tx.auction.update({
        where: { id: input.auctionId },
        data: {
          status: 'ENDED',
          endsAt: serverNow,
          endedAt: serverNow,
          version: { increment: 1 },
        },
      });

      const finalized = await finalizeAuctionRowInTransaction(tx, input.auctionId, serverNow);

      if (!finalized) {
        throw new ConflictAppError('Auction could not be finalized safely');
      }

      const afterRow = await lockAuctionRow(tx, input.auctionId);

      if (!afterRow) {
        throw new NotFoundAppError('Auction not found after finalization');
      }

      await writeAdminAuditLog({
        tx,
        adminUserId: input.actorUserId,
        action: 'AUCTION_END',
        targetType: 'AUCTION',
        targetId: input.auctionId,
        reason: input.reason,
        beforeData: serializeAuctionRow(auction),
        afterData: serializeAuctionRow(afterRow),
      });

      return tx.auction.findUniqueOrThrow({
        where: { id: input.auctionId },
        select: {
          id: true,
          slug: true,
          title: true,
          description: true,
          imageUrl: true,
          retailPriceCents: true,
          startPriceCents: true,
          currentPriceCents: true,
          bidCostCredits: true,
          priceIncrementCents: true,
          extensionWindowSeconds: true,
          extensionSeconds: true,
          status: true,
          scheduledStartAt: true,
          startedAt: true,
          endsAt: true,
          endedAt: true,
          finalizedAt: true,
          currentLeaderUserId: true,
          winnerUserId: true,
          totalBids: true,
          lastBidAt: true,
          version: true,
          createdByUserId: true,
          createdAt: true,
          updatedAt: true,
        },
      });
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    },
  );
}

export async function cancelAuction(input: CancelAuctionInput) {
  return prisma.$transaction(
    async (tx) => {
      await requireAdminActor(tx, input.actorUserId);

      const auction = await lockAuctionRow(tx, input.auctionId);

      if (!auction) {
        throw new NotFoundAppError('Auction not found');
      }

      if (auction.status !== 'DRAFT' && auction.status !== 'SCHEDULED') {
        throw new ConflictAppError('Only draft or scheduled auctions can be cancelled safely');
      }

      if (auction.total_bids !== 0 || auction.current_leader_user_id || auction.winner_user_id || auction.last_bid_at || auction.started_at) {
        throw new ConflictAppError('Started or partially-active auctions cannot be cancelled through this flow');
      }

      const serverNow = new Date();
      const cancelled = await tx.auction.update({
        where: { id: input.auctionId },
        data: {
          status: 'CANCELLED',
          endedAt: serverNow,
          version: { increment: 1 },
        },
        select: {
          id: true,
          slug: true,
          title: true,
          description: true,
          imageUrl: true,
          retailPriceCents: true,
          startPriceCents: true,
          currentPriceCents: true,
          bidCostCredits: true,
          priceIncrementCents: true,
          extensionWindowSeconds: true,
          extensionSeconds: true,
          status: true,
          scheduledStartAt: true,
          startedAt: true,
          endsAt: true,
          endedAt: true,
          finalizedAt: true,
          currentLeaderUserId: true,
          winnerUserId: true,
          totalBids: true,
          lastBidAt: true,
          version: true,
          createdByUserId: true,
          createdAt: true,
          updatedAt: true,
        },
      });

      await writeAdminAuditLog({
        tx,
        adminUserId: input.actorUserId,
        action: 'AUCTION_UPDATE',
        targetType: 'AUCTION',
        targetId: cancelled.id,
        reason: input.reason,
        beforeData: serializeAuctionRow(auction),
        afterData: {
          ...serializeAuctionRow({
            ...auction,
            status: cancelled.status,
            ended_at: cancelled.endedAt,
            updated_at: cancelled.updatedAt,
            version: cancelled.version,
          }),
        },
      });

      return cancelled;
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    },
  );
}

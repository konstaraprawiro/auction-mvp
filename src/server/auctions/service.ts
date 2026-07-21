import { Prisma, type AuctionStatus } from '@prisma/client';

import { env } from '@/lib/env';
import { prisma } from '@/lib/prisma';
import { finalizeDueAuctions } from '@/server/admin/service';
import { writeAdminAuditLog } from '@/server/audit/service';
import {
  ConflictAppError,
  ForbiddenAppError,
  NotFoundAppError,
  ValidationAppError,
} from '@/server/shared/errors';

type CreateAuctionInput = {
  actorUserId: string;
  slug: string;
  title: string;
  description: string;
  imageUrl?: string | null;
  retailPriceCents: number;
  startPriceCents: number;
  scheduledStartAt?: string | null;
  endsAt?: string | null;
};

type UpdateAuctionInput = {
  actorUserId: string;
  auctionId: string;
  patch: {
    slug?: string;
    title?: string;
    description?: string;
    imageUrl?: string | null;
    retailPriceCents?: number;
    startPriceCents?: number;
    scheduledStartAt?: string | null;
    endsAt?: string | null;
    publicationState?: 'DRAFT' | 'SCHEDULED';
  };
};

type AdminAuctionRecord = {
  id: string;
  slug: string;
  title: string;
  description: string;
  imageUrl: string | null;
  retailPriceCents: number;
  startPriceCents: number;
  currentPriceCents: number;
  bidCostCredits: number;
  priceIncrementCents: number;
  extensionWindowSeconds: number;
  extensionSeconds: number;
  status: AuctionStatus;
  scheduledStartAt: Date | null;
  startedAt: Date | null;
  endsAt: Date | null;
  endedAt: Date | null;
  finalizedAt: Date | null;
  currentLeaderUserId: string | null;
  winnerUserId: string | null;
  totalBids: number;
  lastBidAt: Date | null;
  version: number;
  createdByUserId: string;
  createdAt: Date;
  updatedAt: Date;
};

const EDITABLE_AUCTION_STATUSES = new Set<AuctionStatus>(['DRAFT', 'SCHEDULED']);

function resolveReadableAuctionStatus(status: AuctionStatus, endsAt: Date | null) {
  if (status === 'LIVE' && endsAt && endsAt.getTime() <= Date.now()) {
    return 'ENDED' as const;
  }

  return status;
}

function publicAuctionSelect() {
  return {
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
    totalBids: true,
    lastBidAt: true,
    currentLeaderUserId: true,
  };
}

function adminAuctionSelect() {
  return {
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
  } satisfies Prisma.AuctionSelect;
}

function toIsoStringOrNull(value: Date | null) {
  return value ? value.toISOString() : null;
}

function serializeAuctionForAudit(auction: AdminAuctionRecord) {
  return {
    id: auction.id,
    slug: auction.slug,
    title: auction.title,
    description: auction.description,
    imageUrl: auction.imageUrl,
    retailPriceCents: auction.retailPriceCents,
    startPriceCents: auction.startPriceCents,
    currentPriceCents: auction.currentPriceCents,
    bidCostCredits: auction.bidCostCredits,
    priceIncrementCents: auction.priceIncrementCents,
    extensionWindowSeconds: auction.extensionWindowSeconds,
    extensionSeconds: auction.extensionSeconds,
    status: auction.status,
    scheduledStartAt: toIsoStringOrNull(auction.scheduledStartAt),
    startedAt: toIsoStringOrNull(auction.startedAt),
    endsAt: toIsoStringOrNull(auction.endsAt),
    endedAt: toIsoStringOrNull(auction.endedAt),
    finalizedAt: toIsoStringOrNull(auction.finalizedAt),
    currentLeaderUserId: auction.currentLeaderUserId,
    winnerUserId: auction.winnerUserId,
    totalBids: auction.totalBids,
    lastBidAt: toIsoStringOrNull(auction.lastBidAt),
    version: auction.version,
    createdByUserId: auction.createdByUserId,
    createdAt: auction.createdAt.toISOString(),
    updatedAt: auction.updatedAt.toISOString(),
  };
}

function parseOptionalDate(value: string | null | undefined, fieldName: string) {
  if (value === undefined) {
    return undefined;
  }

  if (value === null) {
    return null;
  }

  const parsed = new Date(value);

  if (Number.isNaN(parsed.getTime())) {
    throw new ValidationAppError(`${fieldName} must be a valid ISO datetime`);
  }

  return parsed;
}

function validateAuctionTiming(input: {
  publicationState: 'DRAFT' | 'SCHEDULED';
  scheduledStartAt: Date | null;
  endsAt: Date | null;
  now: Date;
}) {
  if (input.scheduledStartAt && input.scheduledStartAt.getTime() <= input.now.getTime()) {
    throw new ValidationAppError('scheduledStartAt must be in the future');
  }

  if (input.endsAt && input.endsAt.getTime() <= input.now.getTime()) {
    throw new ValidationAppError('endsAt must be in the future');
  }

  if (input.scheduledStartAt && input.endsAt && input.endsAt.getTime() <= input.scheduledStartAt.getTime()) {
    throw new ValidationAppError('endsAt must be after scheduledStartAt');
  }

  if (input.publicationState === 'SCHEDULED') {
    if (!input.scheduledStartAt) {
      throw new ValidationAppError('scheduledStartAt is required before publishing an auction');
    }

    if (!input.endsAt) {
      throw new ValidationAppError('endsAt is required before publishing an auction');
    }
  }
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

function ensureAuctionConfiguration(input: { retailPriceCents: number; startPriceCents: number }) {
  if (input.startPriceCents > input.retailPriceCents) {
    throw new ValidationAppError('startPriceCents cannot exceed retailPriceCents');
  }
}

export async function listPublicAuctions() {
  await finalizeDueAuctions({ limit: 25 });

  const auctions = await prisma.auction.findMany({
    where: {
      status: {
        in: ['SCHEDULED', 'LIVE', 'ENDED', 'FINALIZED'],
      },
    },
    orderBy: [{ endsAt: 'asc' }, { createdAt: 'desc' }],
    select: publicAuctionSelect(),
  });

  return auctions.map((auction) => ({
    ...auction,
    readableStatus: resolveReadableAuctionStatus(auction.status, auction.endsAt),
  }));
}

export async function getPublicAuctionBySlug(slug: string) {
  await finalizeDueAuctions({ limit: 25 });

  const auction = await prisma.auction.findUnique({
    where: { slug },
    select: publicAuctionSelect(),
  });

  if (!auction) {
    return null;
  }

  return {
    ...auction,
    readableStatus: resolveReadableAuctionStatus(auction.status, auction.endsAt),
  };
}

export async function getAuctionActivity(slug: string) {
  const auction = await prisma.auction.findUnique({
    where: { slug },
    select: { id: true },
  });

  if (!auction) {
    return null;
  }

  const bids = await prisma.bid.findMany({
    where: { auctionId: auction.id },
    orderBy: { auctionBidSeq: 'desc' },
    take: 50,
    select: {
      id: true,
      auctionBidSeq: true,
      priceAfterCents: true,
      placedAt: true,
      userId: true,
    },
  });

  return bids.map((bid) => ({
    ...bid,
    maskedUserId: `${bid.userId.slice(0, 6)}…${bid.userId.slice(-4)}`,
  }));
}

export async function createAuction(input: CreateAuctionInput) {
  return prisma.$transaction(
    async (tx) => {
      await requireAdminActor(tx, input.actorUserId);

      const now = new Date();
      const scheduledStartAt = parseOptionalDate(input.scheduledStartAt, 'scheduledStartAt') ?? null;
      const endsAt = parseOptionalDate(input.endsAt, 'endsAt') ?? null;

      ensureAuctionConfiguration({
        retailPriceCents: input.retailPriceCents,
        startPriceCents: input.startPriceCents,
      });

      validateAuctionTiming({
        publicationState: 'DRAFT',
        scheduledStartAt,
        endsAt,
        now,
      });

      const created = await tx.auction.create({
        data: {
          slug: input.slug,
          title: input.title,
          description: input.description,
          imageUrl: input.imageUrl ?? null,
          retailPriceCents: input.retailPriceCents,
          startPriceCents: input.startPriceCents,
          currentPriceCents: input.startPriceCents,
          bidCostCredits: env.AUCTION_BID_COST_CREDITS,
          priceIncrementCents: env.AUCTION_PRICE_INCREMENT_CENTS,
          extensionWindowSeconds: env.AUCTION_EXTENSION_WINDOW_SECONDS,
          extensionSeconds: env.AUCTION_EXTENSION_SECONDS,
          status: 'DRAFT',
          scheduledStartAt,
          endsAt,
          createdByUserId: input.actorUserId,
        },
        select: adminAuctionSelect(),
      });

      await writeAdminAuditLog({
        tx,
        adminUserId: input.actorUserId,
        action: 'AUCTION_CREATE',
        targetType: 'AUCTION',
        targetId: created.id,
        beforeData: null,
        afterData: serializeAuctionForAudit(created),
      });

      return created;
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    },
  );
}

export async function updateAuction(input: UpdateAuctionInput) {
  try {
    return await prisma.$transaction(
      async (tx) => {
        await requireAdminActor(tx, input.actorUserId);

        const existing = await tx.auction.findUnique({
          where: { id: input.auctionId },
          select: adminAuctionSelect(),
        });

        if (!existing) {
          throw new NotFoundAppError('Auction not found');
        }

        if (!EDITABLE_AUCTION_STATUSES.has(existing.status)) {
          throw new ConflictAppError('Only draft or scheduled auctions can be edited');
        }

        const nextRetailPriceCents = input.patch.retailPriceCents ?? existing.retailPriceCents;
        const nextStartPriceCents = input.patch.startPriceCents ?? existing.startPriceCents;
        const nextScheduledStartAt = parseOptionalDate(input.patch.scheduledStartAt, 'scheduledStartAt') ?? existing.scheduledStartAt;
        const nextEndsAt = parseOptionalDate(input.patch.endsAt, 'endsAt') ?? existing.endsAt;
        const publicationState = input.patch.publicationState ?? existing.status;
        const now = new Date();

        if (publicationState !== 'DRAFT' && publicationState !== 'SCHEDULED') {
          throw new ValidationAppError('publicationState must keep the auction in draft or scheduled state');
        }

        ensureAuctionConfiguration({
          retailPriceCents: nextRetailPriceCents,
          startPriceCents: nextStartPriceCents,
        });

        validateAuctionTiming({
          publicationState,
          scheduledStartAt: nextScheduledStartAt,
          endsAt: nextEndsAt,
          now,
        });

        const updated = await tx.auction.update({
          where: { id: input.auctionId },
          data: {
            slug: input.patch.slug ?? existing.slug,
            title: input.patch.title ?? existing.title,
            description: input.patch.description ?? existing.description,
            imageUrl: input.patch.imageUrl === undefined ? existing.imageUrl : input.patch.imageUrl,
            retailPriceCents: nextRetailPriceCents,
            startPriceCents: nextStartPriceCents,
            currentPriceCents: nextStartPriceCents,
            scheduledStartAt: nextScheduledStartAt,
            endsAt: nextEndsAt,
            status: publicationState,
            version: { increment: 1 },
          },
          select: adminAuctionSelect(),
        });

        await writeAdminAuditLog({
          tx,
          adminUserId: input.actorUserId,
          action: 'AUCTION_UPDATE',
          targetType: 'AUCTION',
          targetId: updated.id,
          beforeData: serializeAuctionForAudit(existing),
          afterData: serializeAuctionForAudit(updated),
        });

        return updated;
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      },
    );
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ConflictAppError('Auction slug already exists');
    }

    throw error;
  }
}

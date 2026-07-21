import { randomUUID } from 'node:crypto';

import { Prisma, type AuctionStatus, type IdempotencyStatus } from '@prisma/client';

import { prisma } from '@/lib/prisma';
import { finalizeAuctionRowInTransaction } from '@/server/admin/service';

export type BidRejectReasonCode =
  | 'UNAUTHENTICATED'
  | 'ACCOUNT_SUSPENDED'
  | 'EMAIL_NOT_VERIFIED'
  | 'AUCTION_NOT_FOUND'
  | 'AUCTION_NOT_LIVE'
  | 'AUCTION_NOT_STARTED'
  | 'AUCTION_ENDED'
  | 'ALREADY_LEADING'
  | 'INSUFFICIENT_CREDITS'
  | 'IDEMPOTENCY_CONFLICT'
  | 'RATE_LIMITED'
  | 'CONCURRENCY_RETRY';

export type PlaceBidSuccess = {
  accepted: true;
  reasonCode: null;
  outcomeCode: 'ACCEPTED';
  message: string;
  auctionId: string;
  bidId: string;
  bidSeq: number;
  currentPriceCents: number;
  currentLeaderUserId: string;
  totalBids: number;
  totalBidsAfter: number;
  endsAt: string;
  endsAtAfter: string;
  walletBalanceCredits: number;
  walletBalanceBeforeCredits: number;
  walletBalanceAfterCredits: number;
  serverNow: string;
};

export type PlaceBidFailure = {
  accepted: false;
  reasonCode: BidRejectReasonCode;
  outcomeCode: BidRejectReasonCode;
  message: string;
  auctionId: string;
  serverNow: string;
  walletBalanceBeforeCredits: number | null;
  walletBalanceAfterCredits: number | null;
  totalBidsAfter: number | null;
  endsAtAfter: string | null;
};

export type PlaceBidResult = PlaceBidSuccess | PlaceBidFailure;

export type PlaceBidInput = {
  auctionId: string;
  idempotencyKey: string;
  actorUserId: string;
  actorIpAddress?: string | null;
};

type LockedAuctionRow = {
  id: string;
  status: AuctionStatus;
  started_at: Date | null;
  ends_at: Date | null;
  current_leader_user_id: string | null;
  current_price_cents: number;
  price_increment_cents: number;
  bid_cost_credits: number;
  extension_window_seconds: number;
  extension_seconds: number;
  total_bids: number;
};

type LockedWalletRow = {
  id: string;
  current_balance_credits: number;
};

type DbNowRow = {
  now: Date;
};

type LockedIdempotencyRow = {
  id: string;
  request_hash: string;
  status: IdempotencyStatus;
  response_body: Prisma.JsonValue | null;
};

function buildFailure(
  auctionId: string,
  reasonCode: BidRejectReasonCode,
  message: string,
  serverNow: Date,
  metadata?: {
    walletBalanceBeforeCredits?: number | null;
    walletBalanceAfterCredits?: number | null;
    totalBidsAfter?: number | null;
    endsAtAfter?: Date | null;
  },
): PlaceBidFailure {
  return {
    accepted: false,
    reasonCode,
    outcomeCode: reasonCode,
    message,
    auctionId,
    serverNow: serverNow.toISOString(),
    walletBalanceBeforeCredits: metadata?.walletBalanceBeforeCredits ?? null,
    walletBalanceAfterCredits: metadata?.walletBalanceAfterCredits ?? null,
    totalBidsAfter: metadata?.totalBidsAfter ?? null,
    endsAtAfter: metadata?.endsAtAfter ? metadata.endsAtAfter.toISOString() : null,
  };
}

function isPlaceBidResult(value: Prisma.JsonValue | null): value is PlaceBidResult {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }

  return 'accepted' in value && 'auctionId' in value;
}

function isRetryableConcurrencyError(error: unknown) {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
    return true;
  }

  if (error instanceof Error) {
    const message = error.message.toLowerCase();
    return message.includes('could not serialize access') || message.includes('deadlock detected');
  }

  return false;
}

function getBidWindowResult(auction: LockedAuctionRow, serverNow: Date) {
  if (!auction.started_at) {
    return 'AUCTION_NOT_STARTED' as const;
  }

  if (!auction.ends_at) {
    return 'AUCTION_NOT_LIVE' as const;
  }

  if (auction.status !== 'LIVE') {
    return auction.status === 'SCHEDULED' ? ('AUCTION_NOT_STARTED' as const) : ('AUCTION_NOT_LIVE' as const);
  }

  if (auction.ends_at.getTime() <= serverNow.getTime()) {
    return 'AUCTION_ENDED' as const;
  }

  return null;
}

async function createOrReplayIdempotency(
  tx: Prisma.TransactionClient,
  input: PlaceBidInput,
  requestHash: string,
): Promise<{ id: string; replayResult: PlaceBidResult | null } | { conflict: PlaceBidFailure }> {
  const actorKey = `user:${input.actorUserId}`;

  const insertedRows = await tx.$queryRaw<Array<{ id: string }>>`
    INSERT INTO idempotency_keys (
      id,
      scope,
      actor_key,
      actor_user_id,
      idempotency_key,
      request_hash,
      status,
      created_at,
      updated_at
    )
    VALUES (
      ${randomUUID()},
      'PLACE_BID',
      ${actorKey},
      ${input.actorUserId},
      ${input.idempotencyKey},
      ${requestHash},
      'PROCESSING',
      clock_timestamp(),
      clock_timestamp()
    )
    ON CONFLICT (scope, actor_key, idempotency_key) DO NOTHING
    RETURNING id
  `;

  const inserted = insertedRows[0];

  if (inserted) {
    return { id: inserted.id, replayResult: null };
  }

  const rows = await tx.$queryRaw<LockedIdempotencyRow[]>`
    SELECT id, request_hash, status, response_body
    FROM idempotency_keys
    WHERE scope = 'PLACE_BID'
      AND actor_key = ${actorKey}
      AND idempotency_key = ${input.idempotencyKey}
    FOR UPDATE
  `;

  const existing = rows[0];
  const serverNow = new Date();

  if (!existing) {
    return {
      conflict: buildFailure(input.auctionId, 'CONCURRENCY_RETRY', 'Idempotency state changed during request, please retry.', serverNow),
    };
  }

  if (existing.request_hash !== requestHash) {
    return {
      conflict: buildFailure(input.auctionId, 'IDEMPOTENCY_CONFLICT', 'Same idempotency key used with a different payload.', serverNow),
    };
  }

  if (existing.status === 'SUCCEEDED' || existing.status === 'FAILED') {
    if (isPlaceBidResult(existing.response_body)) {
      return { id: existing.id, replayResult: existing.response_body };
    }

    return {
      conflict: buildFailure(input.auctionId, 'CONCURRENCY_RETRY', 'Stored idempotency response is invalid, please retry.', serverNow),
    };
  }

  return {
    conflict: buildFailure(input.auctionId, 'CONCURRENCY_RETRY', 'Request with this idempotency key is still processing.', serverNow),
  };
}

async function persistIdempotencyResult(
  tx: Prisma.TransactionClient,
  idempotencyId: string,
  result: PlaceBidResult,
  resourceId?: string,
) {
  await tx.idempotencyKey.update({
    where: { id: idempotencyId },
    data: {
      status: result.accepted ? 'SUCCEEDED' : 'FAILED',
      responseCode: result.accepted ? 200 : mapBidResultToHttpStatus(result),
      responseBody: result as Prisma.InputJsonValue,
      resourceType: 'bid',
      resourceId: resourceId ?? null,
    },
  });
}

async function executePlaceBid(input: PlaceBidInput): Promise<PlaceBidResult> {
  const requestHash = JSON.stringify({ auctionId: input.auctionId, actorUserId: input.actorUserId });

  return prisma.$transaction(
    async (tx) => {
      const idem = await createOrReplayIdempotency(tx, input, requestHash);

      if ('conflict' in idem) {
        return idem.conflict;
      }

      if (idem.replayResult) {
        return idem.replayResult;
      }

      const idempotencyId = idem.id;

      const [auction] = await tx.$queryRaw<LockedAuctionRow[]>`
        SELECT
          id,
          status,
          started_at,
          ends_at,
          current_leader_user_id,
          current_price_cents,
          price_increment_cents,
          bid_cost_credits,
          extension_window_seconds,
          extension_seconds,
          total_bids
        FROM auctions
        WHERE id = ${input.auctionId}
        FOR UPDATE
      `;

      const [wallet] = await tx.$queryRaw<LockedWalletRow[]>`
        SELECT id, current_balance_credits
        FROM wallet_accounts
        WHERE user_id = ${input.actorUserId}
        FOR UPDATE
      `;

      const [dbNow] = await tx.$queryRaw<DbNowRow[]>`SELECT clock_timestamp() AS now`;
      const serverNow = dbNow?.now ?? new Date();

      if (!auction) {
        const result = buildFailure(input.auctionId, 'AUCTION_NOT_FOUND', 'Auction not found.', serverNow);
        await persistIdempotencyResult(tx, idempotencyId, result);
        return result;
      }

      const user = await tx.user.findUnique({
        where: { id: input.actorUserId },
        select: { status: true, emailVerified: true },
      });

      if (!user || user.status !== 'ACTIVE') {
        const result = buildFailure(input.auctionId, 'ACCOUNT_SUSPENDED', 'Account is not active.', serverNow, {
          walletBalanceBeforeCredits: wallet?.current_balance_credits ?? null,
          endsAtAfter: auction.ends_at,
          totalBidsAfter: auction.total_bids,
        });
        await persistIdempotencyResult(tx, idempotencyId, result);
        return result;
      }

      if (!user.emailVerified) {
        const result = buildFailure(input.auctionId, 'EMAIL_NOT_VERIFIED', 'Email must be verified before bidding.', serverNow, {
          walletBalanceBeforeCredits: wallet?.current_balance_credits ?? null,
          endsAtAfter: auction.ends_at,
          totalBidsAfter: auction.total_bids,
        });
        await persistIdempotencyResult(tx, idempotencyId, result);
        return result;
      }

      const timingFailure = getBidWindowResult(auction, serverNow);
      if (timingFailure) {
        if (timingFailure === 'AUCTION_ENDED') {
          await finalizeAuctionRowInTransaction(tx, input.auctionId, serverNow);
        }

        const result = buildFailure(input.auctionId, timingFailure, 'Auction is not currently accepting bids.', serverNow, {
          walletBalanceBeforeCredits: wallet?.current_balance_credits ?? null,
          endsAtAfter: auction.ends_at,
          totalBidsAfter: auction.total_bids,
        });
        await persistIdempotencyResult(tx, idempotencyId, result);
        return result;
      }

      if (auction.current_leader_user_id === input.actorUserId) {
        const result = buildFailure(input.auctionId, 'ALREADY_LEADING', 'Current leader cannot place another bid.', serverNow, {
          walletBalanceBeforeCredits: wallet?.current_balance_credits ?? null,
          endsAtAfter: auction.ends_at,
          totalBidsAfter: auction.total_bids,
        });
        await persistIdempotencyResult(tx, idempotencyId, result);
        return result;
      }

      if (!wallet || wallet.current_balance_credits < auction.bid_cost_credits) {
        const result = buildFailure(input.auctionId, 'INSUFFICIENT_CREDITS', 'Not enough credits to place this bid.', serverNow, {
          walletBalanceBeforeCredits: wallet?.current_balance_credits ?? null,
          walletBalanceAfterCredits: wallet?.current_balance_credits ?? null,
          endsAtAfter: auction.ends_at,
          totalBidsAfter: auction.total_bids,
        });
        await persistIdempotencyResult(tx, idempotencyId, result);
        return result;
      }

      const bidId = randomUUID();
      const walletLedgerId = randomUUID();
      const bidSeq = auction.total_bids + 1;
      const currentPriceCents = auction.current_price_cents + auction.price_increment_cents;
      const remainingMs = auction.ends_at!.getTime() - serverNow.getTime();
      const shouldResetTimer = remainingMs <= auction.extension_window_seconds * 1000;
      const resultingEndsAt = shouldResetTimer
        ? new Date(serverNow.getTime() + auction.extension_seconds * 1000)
        : auction.ends_at!;
      const walletBalanceAfter = wallet.current_balance_credits - auction.bid_cost_credits;

      await tx.walletLedger.create({
        data: {
          id: walletLedgerId,
          walletAccountId: wallet.id,
          userId: input.actorUserId,
          entryType: 'DEBIT',
          reasonCode: 'BID_SPEND',
          amountCredits: auction.bid_cost_credits,
          balanceBeforeCredits: wallet.current_balance_credits,
          balanceAfterCredits: walletBalanceAfter,
          referenceType: 'BID',
          referenceId: bidId,
          auctionId: input.auctionId,
        },
      });

      await tx.walletAccount.update({
        where: { id: wallet.id },
        data: {
          currentBalanceCredits: walletBalanceAfter,
          version: { increment: 1 },
        },
      });

      await tx.bid.create({
        data: {
          id: bidId,
          auctionId: input.auctionId,
          userId: input.actorUserId,
          auctionBidSeq: bidSeq,
          bidCostCredits: auction.bid_cost_credits,
          priceBeforeCents: auction.current_price_cents,
          priceAfterCents: currentPriceCents,
          placedAt: serverNow,
          resultingEndsAt,
          walletLedgerId,
          idempotencyKeyId: idempotencyId,
        },
      });

      await tx.auction.update({
        where: { id: input.auctionId },
        data: {
          currentPriceCents,
          currentLeaderUserId: input.actorUserId,
          totalBids: bidSeq,
          lastBidAt: serverNow,
          endsAt: resultingEndsAt,
          version: { increment: 1 },
        },
      });

      const result: PlaceBidSuccess = {
        accepted: true,
        reasonCode: null,
        outcomeCode: 'ACCEPTED',
        message: 'Bid accepted.',
        auctionId: input.auctionId,
        bidId,
        bidSeq,
        currentPriceCents,
        currentLeaderUserId: input.actorUserId,
        totalBids: bidSeq,
        totalBidsAfter: bidSeq,
        endsAt: resultingEndsAt.toISOString(),
        endsAtAfter: resultingEndsAt.toISOString(),
        walletBalanceCredits: walletBalanceAfter,
        walletBalanceBeforeCredits: wallet.current_balance_credits,
        walletBalanceAfterCredits: walletBalanceAfter,
        serverNow: serverNow.toISOString(),
      };

      await persistIdempotencyResult(tx, idempotencyId, result, bidId);

      return result;
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    },
  );
}

export async function placeBid(input: PlaceBidInput) {
  try {
    return await executePlaceBid(input);
  } catch (error) {
    if (isRetryableConcurrencyError(error)) {
      try {
        return await executePlaceBid(input);
      } catch (retryError) {
        if (isRetryableConcurrencyError(retryError)) {
          return buildFailure(input.auctionId, 'CONCURRENCY_RETRY', 'Concurrent bid conflict, please retry.', new Date());
        }

        throw retryError;
      }
    }

    throw error;
  }
}

export function mapBidResultToHttpStatus(result: PlaceBidResult) {
  if (result.accepted) {
    return 200;
  }

  switch (result.reasonCode) {
    case 'UNAUTHENTICATED':
      return 401;
    case 'ACCOUNT_SUSPENDED':
    case 'EMAIL_NOT_VERIFIED':
      return 403;
    case 'AUCTION_NOT_FOUND':
      return 404;
    case 'RATE_LIMITED':
      return 429;
    case 'IDEMPOTENCY_CONFLICT':
    case 'CONCURRENCY_RETRY':
      return 409;
    default:
      return 422;
  }
}

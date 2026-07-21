import { env } from '@/lib/env';
import { logger } from '@/lib/logger';
import { prisma } from '@/lib/prisma';
import { getRequestId } from '@/lib/request-id';
import { requireBoundSessionUser } from '@/server/auth/guards';
import { mapBidResultToHttpStatus, placeBid } from '@/server/bidding/service';
import { resolveClientIp } from '@/server/security/client-ip';
import { checkRateLimit } from '@/server/security/rate-limit';
import { jsonError, jsonOk } from '@/server/shared/http';
import { auctionSlugSchema, placeBidSchema } from '@/server/validation/auction';

export async function POST(request: Request, context: { params: Promise<{ slug: string }> }) {
  const startedAt = performance.now();
  const requestId = getRequestId(request.headers.get('x-request-id'));

  try {
    const user = await requireBoundSessionUser(request);
    const params = auctionSlugSchema.parse(await context.params);
    const idempotencyKey = request.headers.get('Idempotency-Key') ?? '';
    const { ipAddress, source: ipSource } = resolveClientIp({ headers: request.headers });

    const auction = await prisma.auction.findUnique({
      where: { slug: params.slug },
      select: { id: true },
    });

    if (!auction) {
      return jsonOk({
        accepted: false,
        reasonCode: 'AUCTION_NOT_FOUND',
        outcomeCode: 'AUCTION_NOT_FOUND',
        message: 'Auction not found.',
        auctionId: '',
        serverNow: new Date().toISOString(),
        walletBalanceBeforeCredits: null,
        walletBalanceAfterCredits: null,
        totalBidsAfter: null,
        endsAtAfter: null,
      }, { status: 404 });
    }

    const payload = placeBidSchema.parse({ auctionId: auction.id, idempotencyKey });

    const userRateLimit = checkRateLimit({
      namespace: 'bid:user',
      key: user.id,
      limit: env.BID_RATE_LIMIT_USER_MAX_REQUESTS,
      windowSeconds: env.BID_RATE_LIMIT_USER_WINDOW_SECONDS,
    });

    const ipRateLimit = checkRateLimit({
      namespace: 'bid:ip',
      key: ipAddress,
      limit: env.BID_RATE_LIMIT_IP_MAX_REQUESTS,
      windowSeconds: env.BID_RATE_LIMIT_IP_WINDOW_SECONDS,
    });

    if (!userRateLimit.allowed || !ipRateLimit.allowed) {
      const latencyMs = Math.round(performance.now() - startedAt);

      logger.warn({
        request_id: requestId,
        user_id: user.id,
        auction_id: payload.auctionId,
        idempotency_key: payload.idempotencyKey,
        ip_address: ipAddress,
        ip_source: ipSource,
        outcome_code: 'RATE_LIMITED',
        latency_ms: latencyMs,
        wallet_balance_before: null,
        wallet_balance_after: null,
        total_bids_after: null,
        ends_at_after: null,
      }, 'bid_request_rate_limited');

      return jsonOk(
        {
          accepted: false,
          reasonCode: 'RATE_LIMITED',
          outcomeCode: 'RATE_LIMITED',
          message: 'Too many bid requests, please slow down.',
          auctionId: payload.auctionId,
          serverNow: new Date().toISOString(),
          walletBalanceBeforeCredits: null,
          walletBalanceAfterCredits: null,
          totalBidsAfter: null,
          endsAtAfter: null,
        },
        { status: 429 },
      );
    }

    const result = await placeBid({
      auctionId: payload.auctionId,
      idempotencyKey: payload.idempotencyKey,
      actorUserId: user.id,
      actorIpAddress: ipAddress,
    });

    const latencyMs = Math.round(performance.now() - startedAt);
    logger.info({
      request_id: requestId,
      user_id: user.id,
      auction_id: payload.auctionId,
      idempotency_key: payload.idempotencyKey,
      ip_address: ipAddress,
      ip_source: ipSource,
      outcome_code: result.accepted ? 'ACCEPTED' : result.reasonCode,
      latency_ms: latencyMs,
      wallet_balance_before: result.walletBalanceBeforeCredits,
      wallet_balance_after: result.walletBalanceAfterCredits,
      total_bids_after: result.totalBidsAfter,
      ends_at_after: result.endsAtAfter,
    }, 'bid_request_completed');

    return jsonOk(result, { status: mapBidResultToHttpStatus(result) });
  } catch (error) {
    logger.error({
      request_id: requestId,
      error: error instanceof Error ? error.message : 'Unknown bid route error',
    }, 'bid_request_failed');

    return jsonError(error);
  }
}

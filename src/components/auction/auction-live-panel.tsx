'use client';

import type { CSSProperties } from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';

type ActivityItem = {
  id: string;
  auctionBidSeq: number;
  priceAfterCents: number;
  placedAt: string;
  maskedUserId: string;
};

type AuctionSnapshot = {
  id: string;
  slug: string;
  description: string;
  startPriceCents: number;
  currentPriceCents: number;
  bidCostCredits: number;
  priceIncrementCents: number;
  extensionWindowSeconds: number;
  extensionSeconds: number;
  readableStatus: string;
  totalBids: number;
  endsAt: string | null;
};

type SnapshotResponse = {
  auction: AuctionSnapshot;
  activity: ActivityItem[];
};

type BidResponse =
  | {
      accepted: true;
      message: string;
      currentPriceCents: number;
      totalBids: number;
      endsAt: string;
      walletBalanceCredits: number;
    }
  | {
      accepted: false;
      reasonCode: string;
      message: string;
    };

export function AuctionLivePanel({
  initialAuction,
  initialActivity,
  canBid,
}: {
  initialAuction: AuctionSnapshot;
  initialActivity: ActivityItem[];
  canBid: boolean;
}) {
  const [auction, setAuction] = useState(initialAuction);
  const [activity, setActivity] = useState(initialActivity);
  const [message, setMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const refreshSnapshot = useCallback(async () => {
    const response = await fetch(`/api/auctions/${auction.slug}`, {
      method: 'GET',
      cache: 'no-store',
    });

    if (!response.ok) {
      return;
    }

    const payload = (await response.json()) as SnapshotResponse;
    setAuction(payload.auction);
    setActivity(payload.activity);
  }, [auction.slug]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      void refreshSnapshot();
    }, 2000);

    return () => window.clearInterval(timer);
  }, [refreshSnapshot]);

  const canSubmitBid = useMemo(() => canBid && !isSubmitting && auction.readableStatus === 'LIVE', [auction.readableStatus, canBid, isSubmitting]);

  const handlePlaceBid = useCallback(async () => {
    if (!canSubmitBid) {
      return;
    }

    setIsSubmitting(true);
    setMessage(null);

    try {
      const idempotencyKey = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
      const response = await fetch(`/api/auctions/${auction.slug}/bid`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({}),
      });

      const payload = (await response.json()) as BidResponse;

      if (payload.accepted) {
        setAuction((current) => ({
          ...current,
          currentPriceCents: payload.currentPriceCents,
          totalBids: payload.totalBids,
          endsAt: payload.endsAt,
        }));
        setMessage(`Bid accepted. Wallet balance: ${payload.walletBalanceCredits}`);
      } else {
        setMessage(`${payload.reasonCode}: ${payload.message}`);
      }

      await refreshSnapshot();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Failed to place bid');
    } finally {
      setIsSubmitting(false);
    }
  }, [auction.id, canSubmitBid, refreshSnapshot]);

  return (
    <div className="grid" style={{ gap: 16 }}>
      <div className="grid two">
        <div className="card">
          <h2>Current state</h2>
          <p>Current price: {auction.currentPriceCents}</p>
          <p>Start price: {auction.startPriceCents}</p>
          <p>Total bids: {auction.totalBids}</p>
          <p>Ends at: {auction.endsAt ? new Date(auction.endsAt).toLocaleString() : 'TBD'}</p>
          <p className="muted">Status: {auction.readableStatus}</p>
        </div>

        <div className="card">
          <h2>Rules</h2>
          <p>Bid cost: {auction.bidCostCredits} credit</p>
          <p>Increment: {auction.priceIncrementCents}</p>
          <p>Extension window: {auction.extensionWindowSeconds}s</p>
          <p>Extension reset: {auction.extensionSeconds}s</p>
          <button disabled={!canSubmitBid} onClick={handlePlaceBid} style={buttonStyle}>
            {isSubmitting ? 'Placing bid...' : canBid ? 'Place bid' : 'Login to bid'}
          </button>
          {message ? <p className="muted">{message}</p> : null}
        </div>
      </div>

      <div className="card">
        <h2>Recent activity</h2>
        {activity.length === 0 ? (
          <p className="muted">No bid activity yet.</p>
        ) : (
          <ul>
            {activity.map((entry) => (
              <li key={entry.id}>
                #{entry.auctionBidSeq} by {entry.maskedUserId} at {new Date(entry.placedAt).toLocaleString()} → {entry.priceAfterCents}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

const buttonStyle: CSSProperties = {
  padding: '12px 14px',
  borderRadius: 10,
  border: 'none',
  background: '#5b8cff',
  color: '#fff',
  fontWeight: 600,
};

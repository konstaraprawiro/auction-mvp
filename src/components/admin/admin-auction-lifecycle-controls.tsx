'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

function formatApiError(payload: any) {
  if (payload?.error === 'VALIDATION_ERROR' && payload?.details?.fieldErrors) {
    return Object.entries(payload.details.fieldErrors)
      .flatMap(([field, messages]) => (messages as string[]).map((message) => `${field}: ${message}`))
      .join(' | ');
  }

  return payload?.message ?? payload?.error ?? 'Request failed';
}

type AuctionLifecycleControlsProps = {
  auctionId: string;
  status: 'DRAFT' | 'SCHEDULED' | 'LIVE' | 'ENDED' | 'FINALIZED' | 'CANCELLED';
};

export function AdminAuctionLifecycleControls({ auctionId, status }: AuctionLifecycleControlsProps) {
  const router = useRouter();
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [endReason, setEndReason] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function runRequest(path: string, body?: Record<string, unknown>, successMessage?: string) {
    setPendingAction(path);
    setMessage(null);
    setError(null);

    try {
      const response = await fetch(path, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body ?? {}),
      });
      const json = await response.json();

      if (!response.ok) {
        throw new Error(formatApiError(json));
      }

      setMessage(successMessage ?? 'Action completed.');
      router.refresh();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Unexpected request failure');
    } finally {
      setPendingAction(null);
    }
  }

  return (
    <div className="grid">
      <div className="actions-row">
        <button
          className="button"
          type="button"
          disabled={status !== 'DRAFT' && status !== 'SCHEDULED' || !!pendingAction}
          onClick={() => runRequest(`/api/admin/auctions/${auctionId}/start`, undefined, 'Auction started.')}
        >
          {pendingAction === `/api/admin/auctions/${auctionId}/start` ? 'Starting...' : 'Start auction'}
        </button>
        <span className="muted">Allowed from DRAFT or SCHEDULED.</span>
      </div>

      <div className="grid form-grid compact-grid">
        <label className="field field-full">
          <span>End reason</span>
          <input className="input" value={endReason} onChange={(event) => setEndReason(event.target.value)} placeholder="Why is this live auction being closed?" />
        </label>
        <div className="field actions-row">
          <button
            className="button danger"
            type="button"
            disabled={status !== 'LIVE' || !!pendingAction}
            onClick={() => runRequest(`/api/admin/auctions/${auctionId}/end`, { reason: endReason }, 'Auction ended and finalized.')}
          >
            {pendingAction === `/api/admin/auctions/${auctionId}/end` ? 'Ending...' : 'End auction'}
          </button>
          <span className="muted">Allowed from LIVE only, reason required.</span>
        </div>
      </div>

      <div className="grid form-grid compact-grid">
        <label className="field field-full">
          <span>Cancel reason</span>
          <input className="input" value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} placeholder="Why is this pre-live auction being cancelled?" />
        </label>
        <div className="field actions-row">
          <button
            className="button danger"
            type="button"
            disabled={status !== 'DRAFT' && status !== 'SCHEDULED' || !!pendingAction}
            onClick={() => runRequest(`/api/admin/auctions/${auctionId}/cancel`, { reason: cancelReason }, 'Auction cancelled.')}
          >
            {pendingAction === `/api/admin/auctions/${auctionId}/cancel` ? 'Cancelling...' : 'Cancel auction'}
          </button>
          <span className="muted">Allowed from DRAFT or SCHEDULED only, reason required.</span>
        </div>
      </div>

      {message ? <p className="success-text">{message}</p> : null}
      {error ? <p className="error-text">{error}</p> : null}
    </div>
  );
}

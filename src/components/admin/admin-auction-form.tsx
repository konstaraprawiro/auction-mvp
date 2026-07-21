'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';

function toDateTimeLocalValue(value?: string | null) {
  if (!value) {
    return '';
  }

  const date = new Date(value);
  const offsetMs = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16);
}

function toIsoOrNull(value: FormDataEntryValue | null) {
  const text = String(value ?? '').trim();

  if (!text) {
    return null;
  }

  return new Date(text).toISOString();
}

function formatApiError(payload: any) {
  if (payload?.error === 'VALIDATION_ERROR' && payload?.details?.fieldErrors) {
    return Object.entries(payload.details.fieldErrors)
      .flatMap(([field, messages]) => (messages as string[]).map((message) => `${field}: ${message}`))
      .join(' | ');
  }

  return payload?.message ?? payload?.error ?? 'Request failed';
}

type AuctionFormProps = {
  mode: 'create' | 'edit';
  auction?: {
    id: string;
    slug: string;
    title: string;
    description: string;
    imageUrl: string | null;
    retailPriceCents: number;
    startPriceCents: number;
    scheduledStartAt: string | null;
    endsAt: string | null;
    status?: 'DRAFT' | 'SCHEDULED' | 'LIVE' | 'ENDED' | 'FINALIZED' | 'CANCELLED';
  };
};

export function AdminAuctionForm({ mode, auction }: AuctionFormProps) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const initialPublicationState = useMemo(() => {
    if (!auction) {
      return 'DRAFT';
    }

    return auction.status === 'SCHEDULED' ? 'SCHEDULED' : 'DRAFT';
  }, [auction]);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    setSuccess(null);

    try {
      const formData = new FormData(event.currentTarget);
      const payload: Record<string, unknown> = {
        slug: String(formData.get('slug') ?? '').trim(),
        title: String(formData.get('title') ?? '').trim(),
        description: String(formData.get('description') ?? '').trim(),
        imageUrl: String(formData.get('imageUrl') ?? '').trim() || null,
        retailPriceCents: Number(formData.get('retailPriceCents')),
        startPriceCents: Number(formData.get('startPriceCents')),
        scheduledStartAt: toIsoOrNull(formData.get('scheduledStartAt')),
        endsAt: toIsoOrNull(formData.get('endsAt')),
      };

      if (mode === 'edit') {
        payload.publicationState = String(formData.get('publicationState') ?? initialPublicationState);
      }

      const response = await fetch(mode === 'create' ? '/api/admin/auctions' : `/api/admin/auctions/${auction?.id}`, {
        method: mode === 'create' ? 'POST' : 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      const json = await response.json();

      if (!response.ok) {
        throw new Error(formatApiError(json));
      }

      setSuccess(mode === 'create' ? 'Draft created.' : 'Auction updated.');

      if (mode === 'create' && json?.result?.id) {
        router.push(`/admin/auctions/${json.result.id}`);
        router.refresh();
        return;
      }

      router.refresh();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Unexpected request failure');
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="grid form-grid" onSubmit={onSubmit}>
      <label className="field">
        <span>Slug</span>
        <input className="input" name="slug" defaultValue={auction?.slug ?? ''} required />
      </label>
      <label className="field">
        <span>Title</span>
        <input className="input" name="title" defaultValue={auction?.title ?? ''} required />
      </label>
      <label className="field field-full">
        <span>Description</span>
        <textarea className="input textarea" name="description" defaultValue={auction?.description ?? ''} required rows={5} />
      </label>
      <label className="field field-full">
        <span>Image URL</span>
        <input className="input" name="imageUrl" defaultValue={auction?.imageUrl ?? ''} />
      </label>
      <label className="field">
        <span>Retail price (cents)</span>
        <input className="input" type="number" name="retailPriceCents" defaultValue={auction?.retailPriceCents ?? 250000} min={1} required />
      </label>
      <label className="field">
        <span>Start price (cents)</span>
        <input className="input" type="number" name="startPriceCents" defaultValue={auction?.startPriceCents ?? 1000} min={0} required />
      </label>
      <label className="field">
        <span>Scheduled start</span>
        <input className="input" type="datetime-local" name="scheduledStartAt" defaultValue={toDateTimeLocalValue(auction?.scheduledStartAt)} />
      </label>
      <label className="field">
        <span>Ends at</span>
        <input className="input" type="datetime-local" name="endsAt" defaultValue={toDateTimeLocalValue(auction?.endsAt)} />
      </label>
      {mode === 'edit' ? (
        <label className="field">
          <span>Publication state</span>
          <select className="input" name="publicationState" defaultValue={initialPublicationState}>
            <option value="DRAFT">DRAFT</option>
            <option value="SCHEDULED">SCHEDULED</option>
          </select>
        </label>
      ) : null}
      <div className="field field-full actions-row">
        <button className="button" type="submit" disabled={pending}>
          {pending ? 'Saving...' : mode === 'create' ? 'Create draft' : 'Save changes'}
        </button>
        {success ? <span className="success-text">{success}</span> : null}
        {error ? <span className="error-text">{error}</span> : null}
      </div>
    </form>
  );
}

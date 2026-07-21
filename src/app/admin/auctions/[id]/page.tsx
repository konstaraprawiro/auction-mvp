import Link from 'next/link';
import { notFound } from 'next/navigation';

import { AdminAuditLogTable } from '@/components/admin/admin-audit-log-table';
import { AdminAuctionForm } from '@/components/admin/admin-auction-form';
import { AdminAuctionLifecycleControls } from '@/components/admin/admin-auction-lifecycle-controls';
import { CopyInline } from '@/components/admin/copy-inline';
import { getAdminAuctionById, listAdminAuditLogs } from '@/server/admin/read-service';
import { requireAdminPageUser } from '@/server/auth/guards';

export default async function AdminAuctionDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminPageUser();
  const { id } = await params;

  const [auction, auditLogs] = await Promise.all([
    getAdminAuctionById(id),
    listAdminAuditLogs({ targetId: id, targetType: 'AUCTION', limit: 50 }),
  ]);

  if (!auction) {
    notFound();
  }

  const updatedBy = auditLogs[0]?.adminUser ?? null;

  return (
    <main className="grid">
      <div className="card actions-row wrap-row">
        <div>
          <h1>{auction.title}</h1>
          <CopyInline value={auction.id} href={`/admin/auctions/${auction.id}`} />
        </div>
        <div className="actions-row wrap-row">
          <Link className="button link-button" href="/admin/auctions">
            Back to auction list
          </Link>
          <span className="pill">{auction.status}</span>
        </div>
      </div>

      <div className="card grid two">
        <div>
          <h2>Snapshot</h2>
          <div className="grid detail-list">
            <div><strong>Slug:</strong> <CopyInline value={auction.slug} href={`/admin/auctions/${auction.id}`} /></div>
            <div><strong>Retail:</strong> {auction.retailPriceCents}</div>
            <div><strong>Start price:</strong> {auction.startPriceCents}</div>
            <div><strong>Current price:</strong> {auction.currentPriceCents}</div>
            <div><strong>Total bids:</strong> {auction.totalBids}</div>
            <div><strong>Bid cost:</strong> {auction.bidCostCredits}</div>
            <div><strong>Increment:</strong> {auction.priceIncrementCents}</div>
            <div><strong>Extension window:</strong> {auction.extensionWindowSeconds}s</div>
            <div><strong>Extension length:</strong> {auction.extensionSeconds}s</div>
            <div><strong>Scheduled:</strong> {auction.scheduledStartAt ? auction.scheduledStartAt.toLocaleString() : '—'}</div>
            <div><strong>Started:</strong> {auction.startedAt ? auction.startedAt.toLocaleString() : '—'}</div>
            <div><strong>Ends:</strong> {auction.endsAt ? auction.endsAt.toLocaleString() : '—'}</div>
            <div><strong>Ended:</strong> {auction.endedAt ? auction.endedAt.toLocaleString() : '—'}</div>
            <div><strong>Finalized:</strong> {auction.finalizedAt ? auction.finalizedAt.toLocaleString() : '—'}</div>
            <div><strong>Leader:</strong> {auction.currentLeaderUserId ? <CopyInline value={auction.currentLeaderUserId} href={`/admin/users/${auction.currentLeaderUserId}`} /> : '—'}</div>
            <div><strong>Winner:</strong> {auction.winnerUserId ? <CopyInline value={auction.winnerUserId} href={`/admin/users/${auction.winnerUserId}`} /> : '—'}</div>
            <div><strong>Created by:</strong> <CopyInline value={auction.createdByUser.id} href={`/admin/users/${auction.createdByUser.id}`} /> <CopyInline value={auction.createdByUser.email} href={`/admin/users/${auction.createdByUser.id}`} /></div>
            <div><strong>Updated by:</strong> {updatedBy ? <><CopyInline value={updatedBy.id} href={`/admin/users/${updatedBy.id}`} /> <CopyInline value={updatedBy.email} href={`/admin/users/${updatedBy.id}`} /></> : '—'}</div>
            <div><strong>Created at:</strong> {auction.createdAt.toLocaleString()}</div>
            <div><strong>Updated at:</strong> {auction.updatedAt.toLocaleString()}</div>
          </div>
        </div>
        <div>
          <h2>Lifecycle actions</h2>
          <p className="muted">Use reasons for end/cancel so the audit trail stays useful.</p>
          <AdminAuctionLifecycleControls auctionId={auction.id} status={auction.status} />
        </div>
      </div>

      <div className="card grid">
        <div>
          <h2>Edit draft / scheduled auction</h2>
          <p className="muted">Only safe pre-live edits are allowed here.</p>
        </div>
        <AdminAuctionForm
          mode="edit"
          auction={{
            id: auction.id,
            slug: auction.slug,
            title: auction.title,
            description: auction.description,
            imageUrl: auction.imageUrl,
            retailPriceCents: auction.retailPriceCents,
            startPriceCents: auction.startPriceCents,
            scheduledStartAt: auction.scheduledStartAt ? auction.scheduledStartAt.toISOString() : null,
            endsAt: auction.endsAt ? auction.endsAt.toISOString() : null,
            status: auction.status,
          }}
        />
      </div>

      <AdminAuditLogTable logs={auditLogs} title="Auction audit history" />
    </main>
  );
}

import Link from 'next/link';

import { CopyInline } from '@/components/admin/copy-inline';
import { listAdminAuctions } from '@/server/admin/read-service';
import { requireAdminPageUser } from '@/server/auth/guards';

const statusOptions = ['ALL', 'DRAFT', 'SCHEDULED', 'LIVE', 'ENDED', 'FINALIZED', 'CANCELLED'] as const;

export default async function AdminAuctionsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string }>;
}) {
  await requireAdminPageUser();
  const params = await searchParams;
  const q = params.q?.trim() ?? '';
  const requestedStatus = params.status?.toUpperCase() ?? 'ALL';
  const status = statusOptions.includes(requestedStatus as (typeof statusOptions)[number]) && requestedStatus !== 'ALL'
    ? (requestedStatus as 'DRAFT' | 'SCHEDULED' | 'LIVE' | 'ENDED' | 'FINALIZED' | 'CANCELLED')
    : undefined;
  const auctions = await listAdminAuctions({ query: q, status });

  return (
    <main className="grid">
      <div className="card actions-row wrap-row">
        <div>
          <h1>Admin auctions</h1>
          <p className="muted">Operational list across all lifecycle states.</p>
        </div>
        <div className="actions-row">
          <Link className="button link-button" href="/admin">
            Back to admin
          </Link>
          <Link className="button link-button" href="/admin/auctions/new">
            Create draft
          </Link>
        </div>
      </div>

      <div className="card grid">
        <form className="actions-row wrap-row" method="GET">
          <input className="input filter-input" type="search" name="q" defaultValue={q} placeholder="Search title, slug, or exact id" />
          <select className="input filter-select" name="status" defaultValue={status ?? 'ALL'}>
            {statusOptions.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
          <button className="button" type="submit">
            Apply filters
          </button>
          <Link className="button link-button" href="/admin/auctions">
            Clear
          </Link>
        </form>

        {auctions.length === 0 ? (
          <p className="muted">No auctions matched the current filters.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Status</th>
                  <th>Price</th>
                  <th>Bids</th>
                  <th>Schedule</th>
                  <th>Updated</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {auctions.map((auction) => (
                  <tr key={auction.id}>
                    <td>
                      <div>{auction.title}</div>
                      <CopyInline value={auction.slug} href={`/admin/auctions/${auction.id}`} />
                      <CopyInline value={auction.id} href={`/admin/auctions/${auction.id}`} />
                    </td>
                    <td>{auction.status}</td>
                    <td>
                      <div>current {auction.currentPriceCents}</div>
                      <div className="muted">start {auction.startPriceCents}</div>
                    </td>
                    <td>{auction.totalBids}</td>
                    <td>
                      <div>{auction.scheduledStartAt ? auction.scheduledStartAt.toLocaleString() : '—'}</div>
                      <div className="muted">ends {auction.endsAt ? auction.endsAt.toLocaleString() : '—'}</div>
                    </td>
                    <td>{auction.updatedAt.toLocaleString()}</td>
                    <td>
                      <Link className="button link-button small-button" href={`/admin/auctions/${auction.id}`}>
                        Open
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </main>
  );
}

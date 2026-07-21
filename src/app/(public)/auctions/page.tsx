import Link from 'next/link';

import { listPublicAuctions } from '@/server/auctions/service';

export const dynamic = 'force-dynamic';

export default async function AuctionsPage() {
  const auctions = await listPublicAuctions().catch(() => []);

  return (
    <main>
      <div className="card" style={{ marginBottom: 16 }}>
        <h1>Auctions</h1>
        <p className="muted">Read model only for now. Bid engine is intentionally still disabled.</p>
      </div>

      <div className="grid two">
        {auctions.length === 0 ? (
          <div className="card">
            <p className="muted">No auctions available yet. Seed data after Prisma migration.</p>
          </div>
        ) : (
          auctions.map((auction) => (
            <Link href={`/auctions/${auction.slug}`} className="card" key={auction.id}>
              <h2>{auction.title}</h2>
              <p className="muted">Status: {auction.readableStatus}</p>
              <p>Current price: {auction.currentPriceCents}</p>
              <p>Total bids: {auction.totalBids}</p>
              <p className="muted">Ends at: {auction.endsAt ? auction.endsAt.toLocaleString() : 'TBD'}</p>
            </Link>
          ))
        )}
      </div>
    </main>
  );
}

import { notFound } from 'next/navigation';

import { auth } from '@/auth';
import { AuctionLivePanel } from '@/components/auction/auction-live-panel';
import { getAuctionActivity, getPublicAuctionBySlug } from '@/server/auctions/service';

export const dynamic = 'force-dynamic';

export default async function AuctionDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const auction = await getPublicAuctionBySlug(slug).catch(() => null);

  if (!auction) {
    notFound();
  }

  const activity = (await getAuctionActivity(slug).catch(() => [])) ?? [];
  const session = await auth();

  const initialAuction = {
    id: auction.id,
    slug: auction.slug,
    description: auction.description,
    startPriceCents: auction.startPriceCents,
    currentPriceCents: auction.currentPriceCents,
    bidCostCredits: auction.bidCostCredits,
    priceIncrementCents: auction.priceIncrementCents,
    extensionWindowSeconds: auction.extensionWindowSeconds,
    extensionSeconds: auction.extensionSeconds,
    readableStatus: auction.readableStatus,
    totalBids: auction.totalBids,
    endsAt: auction.endsAt ? auction.endsAt.toISOString() : null,
  };

  const initialActivity = activity.map((entry) => ({
    ...entry,
    placedAt: entry.placedAt.toISOString(),
  }));

  return (
    <main>
      <div className="grid" style={{ gap: 16 }}>
        <div className="card">
          <h1>{auction.title}</h1>
          <p className="muted">Status: {auction.readableStatus}</p>
          <p>{auction.description}</p>
        </div>

        <AuctionLivePanel
          initialAuction={initialAuction}
          initialActivity={initialActivity}
          canBid={Boolean(session?.user?.id)}
        />
      </div>
    </main>
  );
}

import Link from 'next/link';

import { AdminAuctionForm } from '@/components/admin/admin-auction-form';
import { requireAdminPageUser } from '@/server/auth/guards';

export default async function NewAdminAuctionPage() {
  await requireAdminPageUser();

  return (
    <main className="grid">
      <div className="card actions-row wrap-row">
        <div>
          <h1>Create draft auction</h1>
          <p className="muted">Draft first, then publish to scheduled or start manually.</p>
        </div>
        <Link className="button link-button" href="/admin/auctions">
          Back to auction list
        </Link>
      </div>

      <div className="card grid">
        <AdminAuctionForm mode="create" />
      </div>
    </main>
  );
}

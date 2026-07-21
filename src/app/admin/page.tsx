import Link from 'next/link';

import { AdminAuditLogTable } from '@/components/admin/admin-audit-log-table';
import { AdminWalletAdjustForm } from '@/components/admin/admin-wallet-adjust-form';
import { listAdminAuditLogs } from '@/server/admin/read-service';
import { requireAdminPageUser } from '@/server/auth/guards';

const actionOptions = ['ALL', 'AUCTION_CREATE', 'AUCTION_UPDATE', 'AUCTION_START', 'AUCTION_END', 'CREDIT_ADJUST'] as const;
const recentWindowOptions = ['ALL', '1h', '24h', '7d', '30d'] as const;

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ actor?: string; action?: string; target?: string; recent?: string }>;
}) {
  const user = await requireAdminPageUser();
  const params = await searchParams;

  const actor = params.actor?.trim() ?? '';
  const target = params.target?.trim() ?? '';
  const requestedAction = params.action?.toUpperCase() ?? 'ALL';
  const requestedRecent = params.recent ?? 'ALL';
  const action = actionOptions.includes(requestedAction as (typeof actionOptions)[number]) && requestedAction !== 'ALL'
    ? (requestedAction as 'AUCTION_CREATE' | 'AUCTION_UPDATE' | 'AUCTION_START' | 'AUCTION_END' | 'CREDIT_ADJUST')
    : undefined;
  const recentWindow = recentWindowOptions.includes(requestedRecent as (typeof recentWindowOptions)[number]) && requestedRecent !== 'ALL'
    ? (requestedRecent as '1h' | '24h' | '7d' | '30d')
    : undefined;

  const logs = await listAdminAuditLogs({
    actorQuery: actor || undefined,
    targetQuery: target || undefined,
    action,
    recentWindow,
    limit: 20,
  });

  return (
    <main className="grid">
      <div className="card grid two">
        <div>
          <h1>Admin</h1>
          <p className="muted">Signed in as {user.email}</p>
          <p className="muted">Internal-only operational UI. Minimal on purpose.</p>
        </div>
        <div className="grid">
          <Link className="button link-button" href="/admin/auctions">
            Open auction list
          </Link>
          <Link className="button link-button" href="/admin/auctions/new">
            Create draft auction
          </Link>
          <p className="muted code">API reference: docs/internal-admin-api.md</p>
        </div>
      </div>

      <div className="card grid">
        <div>
          <h2>Wallet adjustment</h2>
          <p className="muted">Find the user by email first, verify id and balance, then apply the adjustment.</p>
        </div>
        <AdminWalletAdjustForm />
      </div>

      <div className="card grid">
        <div>
          <h2>Audit filters</h2>
          <p className="muted">Filter recent admin mutations by actor, action, target, and time window.</p>
        </div>
        <form className="actions-row wrap-row" method="GET">
          <input className="input filter-input" type="search" name="actor" defaultValue={actor} placeholder="Actor email or name" />
          <select className="input filter-select" name="action" defaultValue={action ?? 'ALL'}>
            {actionOptions.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
          <input className="input filter-input" type="search" name="target" defaultValue={target} placeholder="Target id or type" />
          <select className="input filter-select" name="recent" defaultValue={recentWindow ?? 'ALL'}>
            {recentWindowOptions.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
          <button className="button" type="submit">
            Apply filters
          </button>
          <Link className="button link-button" href="/admin">
            Clear
          </Link>
        </form>
      </div>

      <AdminAuditLogTable logs={logs} title="Recent admin audit log" />
    </main>
  );
}

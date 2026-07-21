import Link from 'next/link';
import { notFound } from 'next/navigation';

import { AdminAuditLogTable } from '@/components/admin/admin-audit-log-table';
import { CopyInline } from '@/components/admin/copy-inline';
import { getAdminUserContextById, listAdminAuditLogs } from '@/server/admin/read-service';
import { requireAdminPageUser } from '@/server/auth/guards';

export default async function AdminUserDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminPageUser();
  const { id } = await params;

  const user = await getAdminUserContextById(id);

  if (!user) {
    notFound();
  }

  const walletLogs = user.walletAccount
    ? await listAdminAuditLogs({ targetId: user.walletAccount.id, targetType: 'WALLET', limit: 20 })
    : [];
  const userLogs = await listAdminAuditLogs({ targetId: user.id, targetType: 'USER', limit: 20 });
  const auditLogs = [...walletLogs, ...userLogs].sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime());

  return (
    <main className="grid">
      <div className="card actions-row wrap-row">
        <div>
          <h1>User context</h1>
          <p className="muted">Internal-only context for wallet and audit investigation.</p>
        </div>
        <div className="actions-row wrap-row">
          <Link className="button link-button" href="/admin">
            Back to admin
          </Link>
          <Link className="button link-button" href={`/admin?actor=${encodeURIComponent(user.email)}`}>
            Filter audits by actor/email
          </Link>
        </div>
      </div>

      <div className="card grid two">
        <div className="grid detail-list">
          <div>
            <strong>Email:</strong> <CopyInline value={user.email} href={`/admin/users/${user.id}`} />
          </div>
          <div>
            <strong>Name:</strong> {user.name ?? '—'}
          </div>
          <div>
            <strong>User ID:</strong> <CopyInline value={user.id} href={`/admin/users/${user.id}`} />
          </div>
          <div>
            <strong>Role:</strong> {user.role}
          </div>
          <div>
            <strong>Status:</strong> {user.status}
          </div>
          <div>
            <strong>Created at:</strong> {user.createdAt.toLocaleString()}
          </div>
          <div>
            <strong>Updated at:</strong> {user.updatedAt.toLocaleString()}
          </div>
        </div>
        <div className="grid detail-list">
          <div>
            <strong>Wallet ID:</strong>{' '}
            {user.walletAccount ? <CopyInline value={user.walletAccount.id} /> : 'No wallet'}
          </div>
          <div>
            <strong>Balance:</strong> {user.walletAccount?.currentBalanceCredits ?? '—'}
          </div>
          <div>
            <strong>Wallet version:</strong> {user.walletAccount?.version ?? '—'}
          </div>
          <div>
            <strong>Wallet updated:</strong> {user.walletAccount ? user.walletAccount.updatedAt.toLocaleString() : '—'}
          </div>
        </div>
      </div>

      <div className="card grid">
        <div>
          <h2>Recent wallet ledger</h2>
          <p className="muted">Latest ledger entries for this user.</p>
        </div>
        {!user.walletAccount?.ledgerEntries.length ? (
          <p className="muted">No wallet ledger entries found.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Ledger ID</th>
                  <th>Entry</th>
                  <th>Balances</th>
                  <th>Reference</th>
                  <th>Created by</th>
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                {user.walletAccount.ledgerEntries.map((entry) => (
                  <tr key={entry.id}>
                    <td>{entry.createdAt.toLocaleString()}</td>
                    <td><CopyInline value={entry.id} /></td>
                    <td>
                      <div>{entry.entryType}</div>
                      <div className="muted">{entry.reasonCode}</div>
                      <div className="muted">{entry.amountCredits} credits</div>
                    </td>
                    <td>
                      <div>{entry.balanceBeforeCredits} → {entry.balanceAfterCredits}</div>
                    </td>
                    <td>
                      <div>{entry.referenceType}</div>
                      {entry.referenceId ? <CopyInline value={entry.referenceId} /> : <span className="muted">—</span>}
                      {entry.auctionId ? (
                        <div className="actions-row">
                          <CopyInline value={entry.auctionId} href={`/admin/auctions/${entry.auctionId}`} />
                          <Link className="button link-button small-button" href={`/admin/auctions/${entry.auctionId}`}>
                            Open auction
                          </Link>
                        </div>
                      ) : null}
                    </td>
                    <td>{entry.createdByUserId ? <CopyInline value={entry.createdByUserId} href={`/admin/users/${entry.createdByUserId}`} /> : '—'}</td>
                    <td>{entry.note ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <AdminAuditLogTable logs={auditLogs} title="User-related audit log" />
    </main>
  );
}

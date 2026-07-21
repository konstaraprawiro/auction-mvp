import { CollapsibleJson } from '@/components/admin/collapsible-json';
import { CopyInline } from '@/components/admin/copy-inline';

type AuditLogRow = {
  id: string;
  action: string;
  targetType: string;
  targetId: string;
  reason: string | null;
  beforeData: unknown;
  afterData: unknown;
  idempotencyKeyId: string | null;
  createdAt: Date;
  adminUser: {
    id: string;
    email: string;
    name: string | null;
  };
};

function extractUserId(value: unknown): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  const maybeUserId = (value as { userId?: unknown }).userId;
  return typeof maybeUserId === 'string' ? maybeUserId : null;
}

function resolveTargetHref(log: AuditLogRow) {
  if (log.targetType === 'AUCTION') {
    return `/admin/auctions/${log.targetId}`;
  }

  if (log.targetType === 'USER') {
    return `/admin/users/${log.targetId}`;
  }

  return undefined;
}

export function AdminAuditLogTable({ logs, title = 'Audit log' }: { logs: AuditLogRow[]; title?: string }) {
  return (
    <div className="card grid">
      <div>
        <h2>{title}</h2>
        <p className="muted">Recent internal admin mutations with before/after payloads.</p>
      </div>

      {logs.length === 0 ? (
        <p className="muted">No audit entries found.</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>When</th>
                <th>Actor</th>
                <th>Action</th>
                <th>Target</th>
                <th>Quick links</th>
                <th>Reason</th>
                <th>Idempotency</th>
                <th>Before</th>
                <th>After</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => {
                const beforeUserId = extractUserId(log.beforeData);
                const afterUserId = extractUserId(log.afterData);
                const uniqueUserIds = Array.from(new Set([beforeUserId, afterUserId].filter(Boolean))) as string[];
                const targetHref = resolveTargetHref(log);

                return (
                  <tr key={log.id}>
                    <td>{log.createdAt.toLocaleString()}</td>
                    <td>
                      <CopyInline value={log.adminUser.email} href={`/admin/users/${log.adminUser.id}`} />
                      <CopyInline value={log.adminUser.id} href={`/admin/users/${log.adminUser.id}`} />
                    </td>
                    <td>{log.action}</td>
                    <td>
                      <div>{log.targetType}</div>
                      <CopyInline value={log.targetId} href={targetHref} />
                    </td>
                    <td>
                      <div className="grid link-stack">
                        {uniqueUserIds.length === 0 ? <span className="muted">—</span> : null}
                        {uniqueUserIds.map((userId) => (
                          <CopyInline key={userId} value={userId} href={`/admin/users/${userId}`} />
                        ))}
                      </div>
                    </td>
                    <td>{log.reason ?? '—'}</td>
                    <td>{log.idempotencyKeyId ? <CopyInline value={log.idempotencyKeyId} /> : '—'}</td>
                    <td>
                      <CollapsibleJson value={log.beforeData} />
                    </td>
                    <td>
                      <CollapsibleJson value={log.afterData} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

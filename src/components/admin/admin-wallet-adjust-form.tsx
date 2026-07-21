'use client';

import { useMemo, useState } from 'react';

import { CopyInline } from '@/components/admin/copy-inline';

function formatApiError(payload: any) {
  if (payload?.error === 'VALIDATION_ERROR' && payload?.details?.fieldErrors) {
    return Object.entries(payload.details.fieldErrors)
      .flatMap(([field, messages]) => (messages as string[]).map((message) => `${field}: ${message}`))
      .join(' | ');
  }

  return payload?.message ?? payload?.error ?? 'Request failed';
}

type LookupUser = {
  id: string;
  email: string;
  name: string | null;
  walletAccount: {
    id: string;
    currentBalanceCredits: number;
  } | null;
};

export function AdminWalletAdjustForm() {
  const [lookupEmail, setLookupEmail] = useState('');
  const [lookupPending, setLookupPending] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupResults, setLookupResults] = useState<LookupUser[]>([]);
  const [selectedUser, setSelectedUser] = useState<LookupUser | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const selectedSummary = useMemo(() => selectedUser, [selectedUser]);

  async function onLookup(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLookupPending(true);
    setLookupError(null);
    setLookupResults([]);
    setSelectedUser(null);
    setSuccess(null);
    setError(null);

    try {
      const response = await fetch(`/api/admin/users/lookup?email=${encodeURIComponent(lookupEmail)}`);
      const json = await response.json();

      if (!response.ok) {
        throw new Error(formatApiError(json));
      }

      setLookupResults(json.users);

      if (!json.users.length) {
        setLookupError('No users matched that email query.');
      }
    } catch (lookupFailure) {
      setLookupError(lookupFailure instanceof Error ? lookupFailure.message : 'Lookup failed');
    } finally {
      setLookupPending(false);
    }
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!selectedUser) {
      setError('Select a user from email lookup results first.');
      return;
    }

    setPending(true);
    setError(null);
    setSuccess(null);

    try {
      const formData = new FormData(event.currentTarget);
      const payload = {
        amountCredits: Number(formData.get('amountCredits')),
        reason: String(formData.get('reason') ?? '').trim(),
        note: String(formData.get('note') ?? '').trim() || undefined,
      };

      const idempotencyKey = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
      const response = await fetch(`/api/admin/wallets/${selectedUser.id}/adjust`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify(payload),
      });
      const json = await response.json();

      if (!response.ok) {
        throw new Error(formatApiError(json));
      }

      const newBalance = json.result.balanceAfterCredits as number;
      setSuccess(
        `Wallet updated for ${selectedUser.email}. ${json.result.entryType} ${json.result.amountCredits} credits, balance ${json.result.balanceBeforeCredits} -> ${newBalance}.`,
      );
      setSelectedUser((current) => (current
        ? {
            ...current,
            walletAccount: current.walletAccount
              ? {
                  ...current.walletAccount,
                  currentBalanceCredits: newBalance,
                }
              : current.walletAccount,
          }
        : current));
      event.currentTarget.reset();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Unexpected request failure');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid">
      <form className="grid form-grid" onSubmit={onLookup}>
        <label className="field field-full">
          <span>Find user by email</span>
          <input
            className="input"
            value={lookupEmail}
            onChange={(event) => setLookupEmail(event.target.value)}
            placeholder="Search by full or partial email"
            required
          />
        </label>
        <div className="field field-full actions-row">
          <button className="button" type="submit" disabled={lookupPending}>
            {lookupPending ? 'Searching...' : 'Search users'}
          </button>
          {lookupError ? <span className="error-text">{lookupError}</span> : null}
        </div>
      </form>

      {lookupResults.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Email</th>
                <th>Name</th>
                <th>User ID</th>
                <th>Wallet balance</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {lookupResults.map((user) => (
                <tr key={user.id}>
                  <td><CopyInline value={user.email} href={`/admin/users/${user.id}`} /></td>
                  <td>{user.name ?? '—'}</td>
                  <td><CopyInline value={user.id} href={`/admin/users/${user.id}`} /></td>
                  <td>{user.walletAccount?.currentBalanceCredits ?? 'No wallet'}</td>
                  <td>
                    <button className="button small-button" type="button" onClick={() => setSelectedUser(user)}>
                      Select
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <div className="card subtle-card grid">
        <div>
          <h3>Selected user</h3>
          <p className="muted">Resolve the email first so the target user id and wallet balance are visible before adjustment.</p>
        </div>
        {selectedSummary ? (
          <div className="grid detail-list">
            <div><strong>Email:</strong> <CopyInline value={selectedSummary.email} href={`/admin/users/${selectedSummary.id}`} /></div>
            <div><strong>User ID:</strong> <CopyInline value={selectedSummary.id} href={`/admin/users/${selectedSummary.id}`} /></div>
            <div><strong>Wallet ID:</strong> {selectedSummary.walletAccount ? <CopyInline value={selectedSummary.walletAccount.id} /> : 'No wallet'}</div>
            <div><strong>Balance:</strong> {selectedSummary.walletAccount?.currentBalanceCredits ?? 'No wallet'}</div>
          </div>
        ) : <p className="muted">No user selected yet.</p>}
      </div>

      <form className="grid form-grid" onSubmit={onSubmit}>
        <label className="field">
          <span>Amount credits</span>
          <input className="input" name="amountCredits" type="number" required disabled={!selectedUser} />
        </label>
        <label className="field">
          <span>Reason</span>
          <input className="input" name="reason" required placeholder="Required operational reason" disabled={!selectedUser} />
        </label>
        <label className="field field-full">
          <span>Note</span>
          <textarea className="input textarea" name="note" rows={4} placeholder="Optional note appended to the immutable ledger entry" disabled={!selectedUser} />
        </label>
        <div className="field field-full actions-row">
          <button className="button" type="submit" disabled={pending || !selectedUser}>
            {pending ? 'Applying...' : 'Apply wallet adjustment'}
          </button>
          {success ? <span className="success-text">{success}</span> : null}
          {error ? <span className="error-text">{error}</span> : null}
        </div>
      </form>
    </div>
  );
}

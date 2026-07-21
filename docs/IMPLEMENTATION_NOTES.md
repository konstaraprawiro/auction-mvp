# Implementation Notes

## Locked decisions

- Bid concurrency model: `SELECT ... FOR UPDATE` inside a single database transaction.
- Isolation level: `Serializable` for the place-bid transaction.
- Retry policy: one server-side retry only for serialization conflicts.
- Duplicate prevention: idempotency key + unique constraints + one atomic transaction.
- Self-bid: not allowed for the current leader.
- Timer extension: reset to 10 seconds when remaining time is 10 seconds or less.
- Rule variation: no auction rule variation in MVP.
- MVP rule storage: global defaults from env, snapshotted into each auction row at creation/start and then immutable.

## Raw SQL / Postgres notes

### 1. Row locking for bid flow
Prisma does not expose `FOR UPDATE` directly in its query builder.
Use `prisma.$transaction()` plus `prisma.$queryRaw` for:

- locking the target auction row
- locking the actor wallet row
- optional locking of the idempotency row when needed

### 2. Partial indexes worth adding in SQL migration
These are not required to start, but are recommended:

```sql
CREATE INDEX IF NOT EXISTS idx_auctions_active_schedule
ON auctions (status, scheduled_start_at)
WHERE status IN ('SCHEDULED', 'LIVE');

CREATE INDEX IF NOT EXISTS idx_auctions_live_ends_at
ON auctions (ends_at)
WHERE status = 'LIVE';
```

### 3. Append-only protections
Protect these tables from updates/deletes with a Postgres trigger:

- bids
- wallet_ledger
- admin_audit_logs

Example approach:

```sql
CREATE OR REPLACE FUNCTION prevent_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'append-only table cannot be modified';
END;
$$ LANGUAGE plpgsql;
```

Then add `BEFORE UPDATE OR DELETE` triggers to each append-only table.

### 4. Useful check constraints in raw SQL
Recommended checks:

- `wallet_accounts.current_balance_credits >= 0`
- `wallet_ledger.amount_credits > 0`
- `auctions.current_price_cents >= 0`
- `auctions.bid_cost_credits > 0`
- `auctions.price_increment_cents > 0`
- `auctions.extension_window_seconds > 0`
- `auctions.extension_seconds > 0`

### 5. Unique constraints already covered in Prisma
Prisma schema already covers:

- session token uniqueness
- auction slug uniqueness
- `(auction_id, auction_bid_seq)` uniqueness
- `wallet_ledger.reference_type + reference_id` uniqueness
- `(scope, actor_key, idempotency_key)` uniqueness

Because Postgres treats `NULL` as distinct, the `wallet_ledger(reference_type, reference_id)` unique constraint still allows multiple rows with `reference_id = NULL`.

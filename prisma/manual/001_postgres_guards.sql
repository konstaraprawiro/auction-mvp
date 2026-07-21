-- Partial indexes for active auctions
CREATE INDEX IF NOT EXISTS idx_auctions_active_schedule
ON auctions (status, scheduled_start_at)
WHERE status IN ('SCHEDULED', 'LIVE');

CREATE INDEX IF NOT EXISTS idx_auctions_live_ends_at
ON auctions (ends_at)
WHERE status = 'LIVE';

-- Basic safety checks
ALTER TABLE wallet_accounts
  DROP CONSTRAINT IF EXISTS wallet_accounts_balance_non_negative,
  ADD CONSTRAINT wallet_accounts_balance_non_negative
  CHECK (current_balance_credits >= 0);

ALTER TABLE wallet_ledger
  DROP CONSTRAINT IF EXISTS wallet_ledger_amount_positive,
  ADD CONSTRAINT wallet_ledger_amount_positive
  CHECK (amount_credits > 0);

ALTER TABLE auctions
  DROP CONSTRAINT IF EXISTS auctions_current_price_non_negative,
  ADD CONSTRAINT auctions_current_price_non_negative
  CHECK (current_price_cents >= 0),
  DROP CONSTRAINT IF EXISTS auctions_start_price_non_negative,
  ADD CONSTRAINT auctions_start_price_non_negative
  CHECK (start_price_cents >= 0),
  DROP CONSTRAINT IF EXISTS auctions_bid_cost_positive,
  ADD CONSTRAINT auctions_bid_cost_positive
  CHECK (bid_cost_credits > 0),
  DROP CONSTRAINT IF EXISTS auctions_increment_positive,
  ADD CONSTRAINT auctions_increment_positive
  CHECK (price_increment_cents > 0),
  DROP CONSTRAINT IF EXISTS auctions_extension_window_positive,
  ADD CONSTRAINT auctions_extension_window_positive
  CHECK (extension_window_seconds > 0),
  DROP CONSTRAINT IF EXISTS auctions_extension_positive,
  ADD CONSTRAINT auctions_extension_positive
  CHECK (extension_seconds > 0);

-- Append-only trigger helper
CREATE OR REPLACE FUNCTION prevent_append_only_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'append-only table cannot be updated or deleted';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_bids_append_only ON bids;
CREATE TRIGGER trg_bids_append_only
BEFORE UPDATE OR DELETE ON bids
FOR EACH ROW
EXECUTE FUNCTION prevent_append_only_mutation();

DROP TRIGGER IF EXISTS trg_wallet_ledger_append_only ON wallet_ledger;
CREATE TRIGGER trg_wallet_ledger_append_only
BEFORE UPDATE OR DELETE ON wallet_ledger
FOR EACH ROW
EXECUTE FUNCTION prevent_append_only_mutation();

DROP TRIGGER IF EXISTS trg_admin_audit_logs_append_only ON admin_audit_logs;
CREATE TRIGGER trg_admin_audit_logs_append_only
BEFORE UPDATE OR DELETE ON admin_audit_logs
FOR EACH ROW
EXECUTE FUNCTION prevent_append_only_mutation();

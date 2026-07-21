# Internal Admin Ops Checklist and Runbook

Validated against the current `auction-mvp` admin tool on 2026-04-15 using the live admin APIs and internal admin pages.

## Preconditions

Before running the checklist:
- app is running and healthy
- database is reachable
- seed admin exists: `admin@example.com / AdminPass123!`
- at least two user accounts exist with credits for bid testing
- open the admin UI in one browser session, and use separate user sessions or private windows for bidder accounts

## End-to-end ops checklist

### 1) Create draft auction

**Action**
- Go to `/admin/auctions/new`
- Fill in slug, title, description, retail price, start price, scheduled start, and end time
- Submit **Create draft**

**Expected result**
- Request succeeds
- You are redirected to the new auction detail page
- Auction status is `DRAFT`
- Audit log later shows `AUCTION_CREATE`

**Watch for operator mistakes**
- slug collision with an existing auction
- `startPriceCents` greater than `retailPriceCents`
- `endsAt` not after `scheduledStartAt`
- future times accidentally entered in the wrong timezone/local clock

---

### 2) Edit and publish scheduled auction

**Action**
- On `/admin/auctions/[id]`, update any safe pre-live fields if needed
- Set publication state to `SCHEDULED`
- Save changes

**Expected result**
- Request succeeds
- Auction status becomes `SCHEDULED`
- Audit log shows `AUCTION_UPDATE`

**Watch for operator mistakes**
- forgetting to set both `scheduledStartAt` and `endsAt` before publishing
- assuming “publish scheduled” also auto-starts the auction later, it currently does **not**

---

### 3) Start auction safely

**Action**
- On auction detail page, click **Start auction**

**Expected result**
- Auction status becomes `LIVE`
- `startedAt` is populated
- current price resets to start price snapshot
- Audit log shows `AUCTION_START`

**Watch for operator mistakes**
- starting an auction too early because the current UI allows explicit start even if the scheduled time is still in the future
- assuming scheduled auctions will auto-go-live without this explicit step

---

### 4) Place test bids from users

**Action**
- Log in as two normal users in separate sessions/windows
- Open the live auction detail page
- Place at least one bid from user A, then one from user B

**Expected result**
- bids are accepted if users have credits and the auction is live
- current leader changes to the most recent bidder
- `totalBids` increments correctly
- each accepted bid creates exactly one debit ledger entry for that bidder

**Watch for operator mistakes**
- trying to reuse the same logged-in browser session for both users
- bidding with users who have insufficient credits
- not refreshing/reopening the admin detail page after user activity when verifying leader/winner state

---

### 5) End auction safely

**Action**
- On auction detail page, enter an operational reason
- Click **End auction**

**Expected result**
- Auction becomes `FINALIZED`
- `endedAt` and `finalizedAt` are set
- `winnerUserId` matches the final leader
- Audit log shows `AUCTION_END` with the provided reason

**Watch for operator mistakes**
- ending without first checking the current leader and total bids
- using vague reasons like “done” that are not useful later in audit review

---

### 6) Inspect audit logs

**Action**
- Go to `/admin`
- Filter audit logs by target id, actor, or action as needed
- Review the auction’s audit trail

**Expected result**
- You can see at least these actions in reverse chronological order:
  - `AUCTION_END`
  - `AUCTION_START`
  - `AUCTION_UPDATE`
  - `AUCTION_CREATE`
- large `beforeData` / `afterData` payloads stay collapsed by default and can be expanded on demand

**Watch for operator mistakes**
- filtering by the wrong target id
- forgetting that wallet-related actions will appear under wallet target ids, not auction target ids

---

### 7) Inspect winner and final state

**Action**
- Return to `/admin/auctions/[id]`
- Verify final metadata and winner state

**Expected result**
- status is `FINALIZED`
- winner id is visible and links to user context
- total bids and final timestamps remain consistent with observed bid activity

**Watch for operator mistakes**
- assuming `updatedBy` is a dedicated stored field; in the current UI it is inferred from the latest audited actor

---

### 8) Adjust wallet balance with reason

**Action**
- Go to `/admin`
- Use **Find user by email**
- Select the intended user after checking resolved user id and wallet balance
- Submit a credit or debit with a clear reason (and optional note)

**Expected result**
- Request succeeds
- success message shows before/after balance
- immutable wallet ledger entry is created
- audit log shows `CREDIT_ADJUST`

**Watch for operator mistakes**
- selecting the wrong user from partial email search results
- using debit amounts that would make the wallet go negative
- entering a reason that is too vague to help later investigation

---

### 9) Verify wallet ledger and user context links

**Action**
- From wallet lookup or audit log, open the user context page `/admin/users/[id]`
- Inspect recent ledger rows and wallet summary

**Expected result**
- user id, email, wallet id, and wallet balance are visible
- recent ledger shows the admin adjustment entry
- ledger ids are copyable
- any auction-associated ledger row has an **Open auction** shortcut

**Watch for operator mistakes**
- reading a stale balance from an earlier lookup result instead of the refreshed user context page

---

### 10) Verify investigation workflow: audit log -> user -> ledger -> auction

**Action**
- Start from the audit log
- Open the relevant user from a linked user id or actor link
- Inspect the user ledger row
- Jump through **Open auction** or the auction id link back to the auction detail page

**Expected result**
- the workflow is fully navigable without manually pasting ids
- copy buttons are available for important identifiers during investigation
- the linked auction page shows the final state, metadata, and audit context needed to explain what happened

**Watch for operator mistakes**
- following the actor admin user when you actually meant the affected end-user from ledger/audit payloads

## Expected results summary from local validation

A realistic local validation was run end-to-end against the current stack and confirmed:
- `DRAFT -> SCHEDULED -> LIVE -> FINALIZED` lifecycle worked correctly
- two user bids were accepted and `totalBids` ended at `2`
- final winner matched the last accepted bidder
- auction audit trail contained `AUCTION_CREATE`, `AUCTION_UPDATE`, `AUCTION_START`, and `AUCTION_END`
- user lookup by partial email returned the expected users and balances
- wallet adjustment with reason succeeded and created a ledger entry with the expected before/after balance
- user context and ledger-to-auction investigation path worked

## Likely operator mistakes to watch for overall

- confusing **publish scheduled** with **auto-start**
- starting an auction before the intended scheduled time because the explicit start button is available
- using weak reasons in end/cancel/wallet actions
- selecting the wrong user from partial email search results
- forgetting to use separate user sessions for bid testing
- investigating by copied ids only when the UI now has direct links that are faster and safer

## Current UX friction / missing operational data

These are not blockers, but they are the main friction points noticed while validating the current tool:

1. **No auto-start for scheduled auctions**
   - `SCHEDULED` is a published pre-live state, not a timed go-live state.
   - Operators need to remember the extra start step.

2. **No built-in test-bid helper in admin**
   - Testing bids still requires separate user sessions or manual login switching.
   - This is workable, but slower than ideal for ops verification.

3. **`updatedBy` is inferred, not stored directly**
   - Auction detail shows the latest audited actor, which is useful, but it is not a dedicated persisted `updatedByUserId` field.

4. **Wallet lookup can return multiple partial-email matches**
   - Safer than raw user-id entry, but operators still need to deliberately select the intended user.

5. **Audit target search is still id/type oriented**
   - Good enough for internal ops, but not yet as fast as a richer semantic investigation panel.

## Bottom line

The current admin tool is already **safe enough to operate for internal ops**, and the main critical flows work end-to-end. The biggest comfort gap is not correctness, it is operator convenience around scheduled starts and multi-user bid testing. The current UI is usable, but still intentionally lean.

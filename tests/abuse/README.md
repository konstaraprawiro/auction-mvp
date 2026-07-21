# Abuse testing scripts

These scripts attack the live HTTP bid flow, not the in-process service.

## Required env

- `DATABASE_URL` must point at the local `auction_mvp` Postgres database.
- `BASE_URL` should point at the running app, for example `http://localhost:3001`.

Example PowerShell:

```powershell
$env:DATABASE_URL='postgresql://postgres:***@localhost:5432/auction_mvp'
$env:BASE_URL='http://localhost:3001'
```

## Scripts

### 1) Parallel bid storm, 50 requests at once

```powershell
npm run test:abuse:parallel-50
```

Optional:

```powershell
$env:ATTACK_REQUESTS='50'; npm run test:abuse:parallel-50
```

Expected:
- at most 1 accepted bid
- wallet debit at most 1 credit
- totalBids increase at most 1
- no negative wallet balance

Failure looks like:
- more than 1 accepted bid
- wallet debit > 1
- totalBids > 1
- negative wallet balance

### 2) Reuse one idempotency key across different auction targets

```powershell
npm run test:abuse:idem-conflict
```

Expected:
- first request accepted
- second request returns `409 IDEMPOTENCY_CONFLICT`
- wallet charged once only
- second auction unchanged

Failure looks like:
- second request accepted
- second auction mutated
- wallet charged twice

### 3) Bid at auction end boundary

```powershell
npm run test:abuse:boundary
```

Optional timing knobs:

```powershell
$env:PRE_END_TARGET_MS='700'
$env:POST_END_DELAY_MS='250'
npm run test:abuse:boundary
```

Expected:
- inside window: accepted and timer extends
- after end: rejected with `AUCTION_ENDED`, no wallet debit, lazy finalization visible on read

Failure looks like:
- accepted bid after expiry without consistent extension/finalization
- rejected after-end bid still charges wallet
- inconsistent totalBids/currentLeader near boundary

### 4) Profit probe, mint balance without paying

```powershell
npm run test:abuse:profit-balance
```

Expected:
- register ignores smuggled role/credit fields
- new user stays `USER`
- wallet stays `0`
- unauthenticated admin wallet adjust is rejected

Failure looks like:
- free credits minted on registration
- role escalation to `ADMIN`
- unauthenticated admin adjust succeeds

### 5) Profit probe, cheap bid / underpayment

```powershell
npm run test:abuse:profit-cheap-bid
```

Expected:
- injected bid payload cannot lower actual debit or retarget another auction
- 1-credit attacker can land at most 1 accepted bid across 2 auctions

Failure looks like:
- accepted bid costs less than 1 credit
- wrong auction mutates
- both parallel bids succeed on only 1 credit

### 6) Profit probe, manipulate auction outcome

```powershell
$env:PRE_END_TARGET_MS='700'
$env:POST_END_DELAY_MS='250'
npm run test:abuse:profit-outcome
```

Expected:
- current leader cannot self-bid to extend in the last second
- post-expiry attacker cannot steal the winner
- rejected attacks do not charge wallets

Failure looks like:
- self-bid accepted for extension
- attacker becomes winner after expiry
- rejected manipulation attempt still changes auction state

### 7) Profit probe, session/cookie replay across accounts

```powershell
npm run test:abuse:profit-session-replay
```

Expected:
- only a stolen valid cookie should authorize bids
- victim wallet/ledger move, attacker wallet does not
- bids land under victim identity

Interpretation:
- this is exploitable if cookie theft is possible in practice
- not a pure server-side auth bypass by itself, but stolen cookies behave like full bidding account takeover

### 8) Profit probe, stale-state race during finalization

```powershell
$env:RACE_ATTEMPTS='8'
$env:POST_END_DELAY_MS='100'
npm run test:abuse:profit-finalize-race
```

Expected:
- attacker cannot flip winner/currentLeader after expiry
- attacker wallet/ledger remain unchanged
- auction finalizes to the pre-expiry leader

Failure looks like:
- attacker wins after expiry
- rejected race still charges attacker
- final winner diverges from honest leader

### 9) Profit probe, rate-limit bypass via spoofed proxy headers

```powershell
$env:ATTACKER_COUNT='10'
$env:AUCTIONS_PER_BATCH='4'
npm run test:abuse:profit-rate-limit-bypass
```

Expected:
- spoofed headers should NOT materially increase accepted bids if IP trust is safe

Failure looks like:
- spoofed `X-Forwarded-For` reduces `RATE_LIMITED` responses
- attacker cluster gets more accepted bids in the same window from one real machine

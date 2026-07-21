# Auction MVP

Security-first auction MVP foundation.

## Implemented in phase 4B / 5

- Prisma schema for auth, auctions, wallet, idempotency, and audit tables
- Auth.js credentials sign-in wiring
- Register flow with password hashing and wallet bootstrap
- Admin page guard boundary
- Public auction listing and detail pages
- Atomic bid engine with idempotency and serializable transactions
- Minimal in-memory rate limiting for login and bid
- Structured bid-path logging
- Lazy + internal finalizer flow
- Polling-based auction detail panel for live state refresh
- Seed script for demo users and sample auctions
- Raw SQL hardening file for Postgres-only protections
- Concurrency and hardening test scripts

## Intentionally not implemented yet

- payment flow
- admin write mutations
- production-grade rate limiter

## Local run

1. Copy env file

```bash
cp .env.example .env
```

2. Install dependencies

```bash
npm install
```

3. Generate Prisma client

```bash
npx prisma generate
```

4. Create the base schema migration and apply it

```bash
npx prisma migrate dev --name init
```

5. Apply Postgres-only guards

```bash
npm run db:guards
```

6. Seed demo data

```bash
npm run db:seed
```

7. Start the app

```bash
npm run dev
```

8. Optional: run concurrency smoke test

```bash
npm run test:concurrency
```

9. Optional: run hardening integration test set

```bash
npm run test:bid-hardening
```

## Demo credentials

- Admin: `admin@example.com` / `AdminPass123!`
- User: `tara@example.com` / `UserPass123!`

## Local bid-engine test

1. Login as `tara@example.com`
2. Open any live auction detail page
3. Click `Place bid`
4. Confirm UI updates after polling
5. Confirm wallet balance decreases by 1 only once per accepted bid
6. Run `npm run test:concurrency` to verify duplicate request and parallel bid behavior
7. Run `npm run test:bid-hardening` for boundary, finalizer, and idempotency edge cases

## Dev rate-limit note

Current rate limiting is intentionally simple:
- in-memory store
- single-process only
- resets on restart
- not shared across multiple instances

This is good enough for local dev and one-node internal testing, but not production-grade.

## Important

Do not add fake bid logic. The bid flow must be implemented only inside one serializable transaction with row locks and idempotency checks.

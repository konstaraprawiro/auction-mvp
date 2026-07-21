# Auction MVP — A Security-First Bidding Engine

> A minimal but **correctness-obsessed** online auction backend: atomic bids under concurrency, idempotent money operations, and an auditable wallet — built to demonstrate how to get the *hard* parts of transactional systems right.

**Stack:** Next.js (App Router) · TypeScript · Prisma · PostgreSQL · Auth.js
**Focus:** concurrency correctness, idempotency, auditability — not UI polish

---

## Why this project exists

Auctions look simple until two people bid on the same item in the same millisecond. Then the interesting questions show up:

- What stops a race condition from accepting **two winning bids** for the same amount?
- What happens if a bid request is **retried** (flaky network, double-click) — does the user get charged twice?
- Can you **prove**, after the fact, exactly what happened to every unit of currency?

This MVP is built around answering those three questions correctly, rather than around features.

---

## What it does

- User auth (credentials via Auth.js) with hashed passwords
- Wallet per user with a full **ledger** (every balance change is an auditable entry, not a mutated number)
- Auctions with a live highest-bid
- A **bid engine** that accepts or rejects bids atomically under concurrent load
- **Idempotent** bid + wallet operations keyed by a client-supplied idempotency key

---

## The interesting parts

### 1. Atomic bids via serializable transactions
Bid placement runs inside a **serializable** database transaction: read the current highest bid, validate the new bid strictly beats it, and commit — all as one atomic unit. If two bids collide, the database serializes them; the loser is rejected cleanly instead of silently overwriting.

### 2. Idempotency as a first-class concept
Every state-changing operation accepts an **idempotency key**. A retried request with the same key returns the *original* result instead of applying the effect twice. This is the difference between "charged once" and "charged twice" when the network is unreliable.

### 3. Money as an append-only ledger
Balances aren't a mutable integer that gets `+=`'d. Every credit and debit is a **ledger entry**; the balance is derived. That makes the whole money trail auditable and reconstructable — the same principle real payment systems rely on.

### 4. Schema-level integrity
The Prisma schema encodes the invariants (uniqueness, relations, constraints) so the database itself refuses illegal states, rather than trusting application code to always remember.

---

## What this demonstrates

- Comfort with **concurrency correctness** (serializable isolation, race conditions, atomic commits)
- **Idempotency** design for safe retries — a pattern most side-projects skip
- **Auditability** thinking (ledger over mutable balance)
- Using the **type system + schema constraints** to make illegal states unrepresentable

---

## Running locally

```bash
npm install
cp .env.example .env        # set DATABASE_URL + AUTH_SECRET
npx prisma migrate dev
npm run dev
```

> This is an MVP focused on backend correctness. It is not a production auction platform — no payment rails, no anti-fraud, no scaling work. The point is the transactional core.

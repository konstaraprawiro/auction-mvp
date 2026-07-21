# Internal Admin API Reference

All endpoints below are **internal-only** and require an authenticated **bound admin session**.

Common error envelope:

```json
{
  "error": "VALIDATION_ERROR | UNAUTHORIZED | FORBIDDEN | NOT_FOUND | CONFLICT | INTERNAL_SERVER_ERROR",
  "message": "Human readable message"
}
```

Zod request validation failures return:

```json
{
  "error": "VALIDATION_ERROR",
  "details": {
    "fieldErrors": {
      "fieldName": ["message"]
    }
  }
}
```

## POST /api/admin/auctions

Create a new **draft** auction.

### Request JSON

```json
{
  "slug": "iphone-15-test",
  "title": "iPhone 15 Test",
  "description": "Internal draft auction for ops use.",
  "imageUrl": "https://example.com/image.jpg",
  "retailPriceCents": 250000,
  "startPriceCents": 1000,
  "scheduledStartAt": "2026-04-16T02:00:00.000Z",
  "endsAt": "2026-04-16T03:00:00.000Z"
}
```

### Validation
- `slug`: 3-120 chars, lowercase letters / numbers / hyphen only
- `title`: 3-255 chars
- `description`: 10-5000 chars
- `imageUrl`: optional, valid URL, max 2048 chars, nullable
- `retailPriceCents`: positive integer
- `startPriceCents`: integer >= 0 and must not exceed `retailPriceCents`
- `scheduledStartAt`: optional ISO datetime, if present must be in the future
- `endsAt`: optional ISO datetime, if present must be in the future
- if both dates are present, `endsAt` must be after `scheduledStartAt`

### Success
- `200 OK`
- Response: `{ "result": <auction> }`
- Created auctions always start in `DRAFT`

### Expected operational errors
- `401 UNAUTHORIZED`: no valid bound session
- `403 FORBIDDEN`: not an admin
- `400 VALIDATION_ERROR`: invalid payload or invalid timing rules
- `409 CONFLICT`: slug already exists

## PATCH /api/admin/auctions/[id]

Edit an existing **draft** or **scheduled** auction.

### Request JSON
Any subset of the create fields plus:

```json
{
  "publicationState": "DRAFT | SCHEDULED"
}
```

Example:

```json
{
  "title": "Updated title",
  "scheduledStartAt": "2026-04-16T02:00:00.000Z",
  "endsAt": "2026-04-16T03:00:00.000Z",
  "publicationState": "SCHEDULED"
}
```

### Validation
- Same field rules as create for any provided fields
- Only `DRAFT` and `SCHEDULED` auctions can be edited
- `publicationState` may only be `DRAFT` or `SCHEDULED`
- `publicationState: "SCHEDULED"` requires both `scheduledStartAt` and `endsAt`
- `currentPriceCents` is reset to `startPriceCents` on safe pre-live edits

### Success
- `200 OK`
- Response: `{ "result": <auction> }`

### Expected operational errors
- `401 UNAUTHORIZED`
- `403 FORBIDDEN`
- `404 NOT_FOUND`: auction id not found
- `400 VALIDATION_ERROR`: invalid fields / timing
- `409 CONFLICT`: slug already exists, or auction is not editable from its current lifecycle state

## POST /api/admin/auctions/[id]/start

Safely move a draft or scheduled auction to `LIVE`.

### Request JSON
- No request body required

### Validation / behavior
- Only `DRAFT` or `SCHEDULED` auctions can be started
- Auction must have `endsAt` in the future
- Auction must not already have bids, leader, winner, or terminal timestamps
- `currentPriceCents` is reset to `startPriceCents`

### Success
- `200 OK`
- Response: `{ "result": <auction> }`

### Expected operational errors
- `401 UNAUTHORIZED`
- `403 FORBIDDEN`
- `404 NOT_FOUND`
- `400 VALIDATION_ERROR`: missing/faulty timing data
- `409 CONFLICT`: unsafe lifecycle state or inconsistent pre-live state

## POST /api/admin/auctions/[id]/end

Safely end and finalize a live auction.

### Request JSON

```json
{
  "reason": "Close auction after manual review"
}
```

### Validation
- `reason`: required, trimmed string, 3-255 chars
- Only `LIVE` auctions can be ended manually
- Endpoint finalizes immediately and sets `winnerUserId` from the current leader when present

### Success
- `200 OK`
- Response: `{ "result": <auction> }`

### Expected operational errors
- `401 UNAUTHORIZED`
- `403 FORBIDDEN`
- `404 NOT_FOUND`
- `400 VALIDATION_ERROR`: missing/invalid reason
- `409 CONFLICT`: auction is not currently live or cannot be finalized safely

## POST /api/admin/auctions/[id]/cancel

Safely cancel a **pre-live** auction.

### Request JSON

```json
{
  "reason": "Catalogue issue found before launch"
}
```

### Validation
- `reason`: required, trimmed string, 3-255 chars
- Only `DRAFT` or `SCHEDULED` auctions can be cancelled
- Started / partially active / bid-bearing auctions are rejected

### Success
- `200 OK`
- Response: `{ "result": <auction> }`

### Expected operational errors
- `401 UNAUTHORIZED`
- `403 FORBIDDEN`
- `404 NOT_FOUND`
- `400 VALIDATION_ERROR`: missing/invalid reason
- `409 CONFLICT`: not cancellable from current state

## POST /api/admin/wallets/[userId]/adjust

Apply an admin credit or debit adjustment with immutable ledger recording.

### Headers
- `Idempotency-Key`: required, 8-255 chars

### Request JSON

```json
{
  "amountCredits": 5,
  "reason": "Manual goodwill credit",
  "note": "Approved by operations"
}
```

Negative amount example:

```json
{
  "amountCredits": -2,
  "reason": "Manual correction"
}
```

### Validation
- `userId`: path param, UUID
- `amountCredits`: non-zero integer
- positive = credit, negative = debit
- `reason`: required, 3-255 chars
- `note`: optional, max 1000 chars
- duplicate idempotency keys with the same payload replay the prior result
- duplicate idempotency keys with a different payload return conflict
- debits may not push balance below zero

### Success
- `200 OK`
- Response:

```json
{
  "result": {
    "walletId": "...",
    "userId": "...",
    "ledgerEntryId": "...",
    "entryType": "CREDIT | DEBIT",
    "reasonCode": "ADMIN_GRANT | ADMIN_DEDUCT",
    "amountCredits": 5,
    "balanceBeforeCredits": 10,
    "balanceAfterCredits": 15,
    "createdAt": "2026-04-15T16:00:00.000Z"
  }
}
```

### Expected operational errors
- `401 UNAUTHORIZED`
- `403 FORBIDDEN`
- `404 NOT_FOUND`: target user or wallet missing
- `400 VALIDATION_ERROR`: malformed payload / missing idempotency header
- `409 CONFLICT`: idempotency conflict or debit would make balance negative

## GET /api/admin/users/lookup

Lookup internal users by full or partial email before wallet operations.

### Query params
- `email`: required, 3-255 chars

### Success
- `200 OK`
- Response:

```json
{
  "users": [
    {
      "id": "...",
      "email": "tara@example.com",
      "name": "Tara",
      "walletAccount": {
        "id": "...",
        "currentBalanceCredits": 50
      }
    }
  ]
}
```

### Expected operational errors
- `401 UNAUTHORIZED`
- `403 FORBIDDEN`
- `400 VALIDATION_ERROR`: invalid or missing `email`

## GET /api/admin/audit-logs

Read recent admin audit logs.

### Query params
- `targetId`: optional UUID
- `targetType`: optional `AUCTION | WALLET | USER`
- `adminUserId`: optional UUID
- `actorQuery`: optional actor email/name substring
- `targetQuery`: optional target id substring or `AUCTION | WALLET | USER`
- `action`: optional `AUCTION_CREATE | AUCTION_UPDATE | AUCTION_START | AUCTION_END | CREDIT_ADJUST`
- `recentWindow`: optional `1h | 24h | 7d | 30d`
- `limit`: optional integer, defaults to 50, max 200

### Success
- `200 OK`
- Response: `{ "logs": [ ... ] }`

Each log includes:
- `id`
- `action`
- `targetType`
- `targetId`
- `reason`
- `beforeData`
- `afterData`
- `idempotencyKeyId`
- `createdAt`
- `adminUser` (`id`, `email`, `name`)

### Expected operational errors
- `401 UNAUTHORIZED`
- `403 FORBIDDEN`
- `400 VALIDATION_ERROR`: invalid query params

## Notes
- There is currently **no dedicated audit-log write endpoint**. Audit entries are created internally by the admin mutation services.
- `SCHEDULED` is the current pre-live published state. Auto-start scheduling is not implemented yet; go-live still uses the explicit safe start flow.

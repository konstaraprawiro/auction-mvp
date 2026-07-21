import assert from 'node:assert/strict';

import { hash } from 'argon2';
import { PrismaClient } from '@prisma/client';

import { cancelAuction, endAuction, startAuction } from '@/server/admin/service';
import { createAuction, updateAuction } from '@/server/auctions/service';
import { AppError } from '@/server/shared/errors';
import { adjustCredits } from '@/server/wallet/service';

const prisma = new PrismaClient();

async function getAdminId() {
  const admin = await prisma.user.findUnique({ where: { email: 'admin@example.com' }, select: { id: true } });

  if (!admin) {
    throw new Error('Seed admin user not found. Run npm run db:seed first.');
  }

  return admin.id;
}

async function createUser(label: string, credits: number) {
  return prisma.user.create({
    data: {
      email: `${label}-${Date.now()}-${Math.random().toString(16).slice(2)}@example.com`,
      name: label,
      emailVerified: new Date(),
      passwordHash: await hash('AdminFlowPass123!'),
      role: 'USER',
      status: 'ACTIVE',
      walletAccount: {
        create: {
          currentBalanceCredits: credits,
        },
      },
    },
    select: {
      id: true,
      walletAccount: {
        select: {
          id: true,
        },
      },
    },
  });
}

async function expectAppError(fn: () => Promise<unknown>, expectedCode: string) {
  try {
    await fn();
    throw new Error(`Expected ${expectedCode} error`);
  } catch (error) {
    assert.ok(error instanceof AppError, 'Expected AppError');
    assert.equal(error.code, expectedCode);
  }
}

async function testAuctionLifecycle(adminId: string) {
  const now = Date.now();
  const scheduledStartAt = new Date(now + 60_000).toISOString();
  const endsAt = new Date(now + 10 * 60_000).toISOString();

  const draft = await createAuction({
    actorUserId: adminId,
    slug: `admin-draft-${Date.now()}`,
    title: 'Draft auction',
    description: 'Auction draft created for lifecycle hardening checks.',
    retailPriceCents: 250_000,
    startPriceCents: 1_000,
    scheduledStartAt,
    endsAt,
  });

  assert.equal(draft.status, 'DRAFT');
  assert.equal(draft.currentPriceCents, draft.startPriceCents);
  assert.equal(draft.totalBids, 0);

  const scheduled = await updateAuction({
    actorUserId: adminId,
    auctionId: draft.id,
    patch: {
      title: 'Published auction',
      publicationState: 'SCHEDULED',
    },
  });

  assert.equal(scheduled.status, 'SCHEDULED');
  assert.equal(scheduled.title, 'Published auction');

  const live = await startAuction({ auctionId: draft.id, actorUserId: adminId });
  assert.equal(live.status, 'LIVE');
  assert.ok(live.startedAt instanceof Date);
  assert.equal(live.totalBids, 0);

  const finalized = await endAuction({
    auctionId: draft.id,
    actorUserId: adminId,
    reason: 'Close the auction safely after validation',
  });

  assert.equal(finalized.status, 'FINALIZED');
  assert.ok(finalized.endedAt instanceof Date);
  assert.ok(finalized.finalizedAt instanceof Date);
  assert.equal(finalized.winnerUserId, null);

  const auditLogs = await prisma.adminAuditLog.findMany({
    where: { targetId: draft.id },
    orderBy: { createdAt: 'asc' },
    select: {
      action: true,
      reason: true,
      beforeData: true,
      afterData: true,
    },
  });

  assert.deepEqual(
    auditLogs.map((log) => log.action),
    ['AUCTION_CREATE', 'AUCTION_UPDATE', 'AUCTION_START', 'AUCTION_END'],
  );
  assert.equal(auditLogs.at(-1)?.reason, 'Close the auction safely after validation');
}

async function testAuctionCancellation(adminId: string) {
  const draft = await createAuction({
    actorUserId: adminId,
    slug: `admin-cancel-${Date.now()}`,
    title: 'Scheduled auction to cancel',
    description: 'Scheduled auction that should be cancelled before going live.',
    retailPriceCents: 180_000,
    startPriceCents: 1_000,
    scheduledStartAt: new Date(Date.now() + 120_000).toISOString(),
    endsAt: new Date(Date.now() + 15 * 60_000).toISOString(),
  });

  await updateAuction({
    actorUserId: adminId,
    auctionId: draft.id,
    patch: {
      publicationState: 'SCHEDULED',
    },
  });

  const cancelled = await cancelAuction({
    auctionId: draft.id,
    actorUserId: adminId,
    reason: 'Catalogue issue found before launch',
  });

  assert.equal(cancelled.status, 'CANCELLED');
  assert.ok(cancelled.endedAt instanceof Date);

  await expectAppError(() => startAuction({ auctionId: draft.id, actorUserId: adminId }), 'CONFLICT');
}

async function testWalletAdjustments(adminId: string) {
  const user = await createUser('wallet-adjust', 5);

  const creditIdempotencyKey = `wallet-credit-${Date.now()}`;
  const firstCredit = await adjustCredits({
    actorUserId: adminId,
    userId: user.id,
    amountCredits: 3,
    reason: 'Manual goodwill credit',
    note: 'Approved by operations',
    idempotencyKey: creditIdempotencyKey,
  });
  const replayCredit = await adjustCredits({
    actorUserId: adminId,
    userId: user.id,
    amountCredits: 3,
    reason: 'Manual goodwill credit',
    note: 'Approved by operations',
    idempotencyKey: creditIdempotencyKey,
  });

  assert.equal(firstCredit.ledgerEntryId, replayCredit.ledgerEntryId);

  const secondCredit = await adjustCredits({
    actorUserId: adminId,
    userId: user.id,
    amountCredits: 1,
    reason: 'Manual bonus top-up',
    idempotencyKey: `wallet-bonus-${Date.now()}`,
  });

  assert.equal(secondCredit.entryType, 'CREDIT');

  const debit = await adjustCredits({
    actorUserId: adminId,
    userId: user.id,
    amountCredits: -2,
    reason: 'Manual correction',
    idempotencyKey: `wallet-debit-${Date.now()}`,
  });

  assert.equal(debit.entryType, 'DEBIT');

  const wallet = await prisma.walletAccount.findUniqueOrThrow({
    where: { userId: user.id },
    select: { currentBalanceCredits: true, id: true },
  });
  assert.equal(wallet.currentBalanceCredits, 7);

  const ledgerEntries = await prisma.walletLedger.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: 'asc' },
    select: { id: true, entryType: true, reasonCode: true, amountCredits: true, createdByUserId: true, note: true },
  });

  assert.equal(ledgerEntries.length, 3);
  assert.deepEqual(
    ledgerEntries.map((entry) => entry.entryType),
    ['CREDIT', 'CREDIT', 'DEBIT'],
  );
  assert.ok(ledgerEntries.every((entry) => entry.createdByUserId === adminId));
  assert.ok(ledgerEntries[0]?.note?.includes('Manual goodwill credit'));

  const failedIdempotencyKey = `wallet-overdraw-${Date.now()}`;
  await expectAppError(
    () =>
      adjustCredits({
        actorUserId: adminId,
        userId: user.id,
        amountCredits: -999,
        reason: 'Attempt invalid overdraw',
        idempotencyKey: failedIdempotencyKey,
      }),
    'CONFLICT',
  );
  await expectAppError(
    () =>
      adjustCredits({
        actorUserId: adminId,
        userId: user.id,
        amountCredits: -999,
        reason: 'Attempt invalid overdraw',
        idempotencyKey: failedIdempotencyKey,
      }),
    'CONFLICT',
  );

  const finalWallet = await prisma.walletAccount.findUniqueOrThrow({
    where: { userId: user.id },
    select: { currentBalanceCredits: true },
  });
  assert.equal(finalWallet.currentBalanceCredits, 7);

  const auditLogs = await prisma.adminAuditLog.findMany({
    where: { targetId: wallet.id, action: 'CREDIT_ADJUST' },
    orderBy: { createdAt: 'asc' },
    select: { idempotencyKeyId: true },
  });
  assert.equal(auditLogs.length, 3);
  assert.ok(auditLogs.every((log) => log.idempotencyKeyId));
}

async function main() {
  const adminId = await getAdminId();

  await testAuctionLifecycle(adminId);
  await testAuctionCancellation(adminId);
  await testWalletAdjustments(adminId);

  console.log('Admin lifecycle + wallet mutation checks passed');
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

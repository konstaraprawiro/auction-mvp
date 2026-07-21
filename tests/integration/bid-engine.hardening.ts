import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { hash } from 'argon2';
import { PrismaClient } from '@prisma/client';

import { finalizeAuctionIfDue } from '@/server/admin/service';
import { placeBid } from '@/server/bidding/service';
import { resetRateLimitStore } from '@/server/security/rate-limit';

const prisma = new PrismaClient();

async function createUser(label: string, credits: number) {
  const user = await prisma.user.create({
    data: {
      email: `${label}-${Date.now()}-${Math.random().toString(16).slice(2)}@example.com`,
      name: label,
      emailVerified: new Date(),
      passwordHash: await hash('TestPass123!'),
      role: 'USER',
      status: 'ACTIVE',
      walletAccount: {
        create: {
          currentBalanceCredits: credits,
        },
      },
    },
    select: { id: true },
  });

  return user;
}

async function createAuction(input: {
  label: string;
  createdByUserId: string;
  status?: 'LIVE' | 'ENDED' | 'FINALIZED';
  endsInSeconds?: number;
  currentLeaderUserId?: string | null;
  totalBids?: number;
  currentPriceCents?: number;
}) {
  const now = new Date();
  const startedAt = new Date(now.getTime() - 60_000);
  const endsAt = new Date(now.getTime() + (input.endsInSeconds ?? 300) * 1000);

  return prisma.auction.create({
    data: {
      slug: `${input.label}-${randomUUID()}`,
      title: input.label,
      description: `Test auction ${input.label}`,
      retailPriceCents: 250000,
      startPriceCents: 1000,
      currentPriceCents: input.currentPriceCents ?? 1000,
      bidCostCredits: 1,
      priceIncrementCents: 1000,
      extensionWindowSeconds: 10,
      extensionSeconds: 10,
      status: input.status ?? 'LIVE',
      scheduledStartAt: startedAt,
      startedAt,
      endsAt,
      endedAt: input.status === 'ENDED' || input.status === 'FINALIZED' ? endsAt : null,
      finalizedAt: input.status === 'FINALIZED' ? endsAt : null,
      currentLeaderUserId: input.currentLeaderUserId ?? null,
      winnerUserId: input.status === 'FINALIZED' ? input.currentLeaderUserId ?? null : null,
      totalBids: input.totalBids ?? 0,
      createdByUserId: input.createdByUserId,
    },
    select: {
      id: true,
      endsAt: true,
      currentPriceCents: true,
    },
  });
}

async function getAuction(auctionId: string) {
  return prisma.auction.findUniqueOrThrow({
    where: { id: auctionId },
    select: {
      status: true,
      totalBids: true,
      currentPriceCents: true,
      winnerUserId: true,
      currentLeaderUserId: true,
      endsAt: true,
      finalizedAt: true,
    },
  });
}

async function getWalletBalance(userId: string) {
  const wallet = await prisma.walletAccount.findUniqueOrThrow({ where: { userId }, select: { currentBalanceCredits: true } });
  return wallet.currentBalanceCredits;
}

async function getAdminId() {
  const admin = await prisma.user.findUnique({ where: { email: 'admin@example.com' }, select: { id: true } });

  if (!admin) {
    throw new Error('Seed admin user not found. Run npm run db:seed first.');
  }

  return admin.id;
}

async function testExpiryBoundary(adminId: string) {
  const user = await createUser('expiry-boundary', 5);
  const auction = await createAuction({ label: 'expiry-boundary', createdByUserId: adminId, endsInSeconds: 0 });

  const result = await placeBid({
    auctionId: auction.id,
    actorUserId: user.id,
    idempotencyKey: `expiry-${randomUUID()}`,
  });

  assert.equal(result.accepted, false);
  assert.equal(result.reasonCode, 'AUCTION_ENDED');
}

async function testTimerExtensionCorrectness(adminId: string) {
  const user = await createUser('timer-extension', 5);
  const auction = await createAuction({ label: 'timer-extension', createdByUserId: adminId, endsInSeconds: 3 });

  const result = await placeBid({
    auctionId: auction.id,
    actorUserId: user.id,
    idempotencyKey: `timer-${randomUUID()}`,
  });

  assert.equal(result.accepted, true);
  assert.ok(new Date(result.endsAt).getTime() > auction.endsAt!.getTime());
}

async function testIdempotencyConflict(adminId: string) {
  const user = await createUser('idempotency-conflict', 5);
  const auctionA = await createAuction({ label: 'idempotency-a', createdByUserId: adminId });
  const auctionB = await createAuction({ label: 'idempotency-b', createdByUserId: adminId });
  const sameKey = `shared-${randomUUID()}`;

  const first = await placeBid({ auctionId: auctionA.id, actorUserId: user.id, idempotencyKey: sameKey });
  const second = await placeBid({ auctionId: auctionB.id, actorUserId: user.id, idempotencyKey: sameKey });

  assert.equal(first.accepted, true);
  assert.equal(second.accepted, false);
  assert.equal(second.reasonCode, 'IDEMPOTENCY_CONFLICT');
}

async function testAlreadyLeading(adminId: string) {
  const user = await createUser('already-leading', 5);
  const auction = await createAuction({ label: 'already-leading', createdByUserId: adminId });

  const first = await placeBid({ auctionId: auction.id, actorUserId: user.id, idempotencyKey: `lead-a-${randomUUID()}` });
  const second = await placeBid({ auctionId: auction.id, actorUserId: user.id, idempotencyKey: `lead-b-${randomUUID()}` });

  assert.equal(first.accepted, true);
  assert.equal(second.accepted, false);
  assert.equal(second.reasonCode, 'ALREADY_LEADING');
}

async function testInsufficientCreditUnderConcurrency(adminId: string) {
  const user = await createUser('low-credit-concurrency', 1);
  const auctionA = await createAuction({ label: 'low-credit-a', createdByUserId: adminId });
  const auctionB = await createAuction({ label: 'low-credit-b', createdByUserId: adminId });

  const [first, second] = await Promise.all([
    placeBid({ auctionId: auctionA.id, actorUserId: user.id, idempotencyKey: `low-a-${randomUUID()}` }),
    placeBid({ auctionId: auctionB.id, actorUserId: user.id, idempotencyKey: `low-b-${randomUUID()}` }),
  ]);

  const acceptedCount = [first, second].filter((result) => result.accepted).length;
  const insufficientCount = [first, second].filter((result) => !result.accepted && result.reasonCode === 'INSUFFICIENT_CREDITS').length;

  assert.equal(acceptedCount, 1);
  assert.equal(insufficientCount, 1);
  assert.equal(await getWalletBalance(user.id), 0);
}

async function testNearBoundaryParallelExtension(adminId: string) {
  const userA = await createUser('near-boundary-a', 5);
  const userB = await createUser('near-boundary-b', 5);
  const auction = await createAuction({ label: 'near-boundary', createdByUserId: adminId, endsInSeconds: 2 });

  const [first, second] = await Promise.all([
    placeBid({ auctionId: auction.id, actorUserId: userA.id, idempotencyKey: `near-a-${randomUUID()}` }),
    placeBid({ auctionId: auction.id, actorUserId: userB.id, idempotencyKey: `near-b-${randomUUID()}` }),
  ]);

  assert.equal(first.accepted, true);
  assert.equal(second.accepted, true);

  const current = await getAuction(auction.id);
  assert.equal(current.totalBids, 2);
  assert.ok(current.endsAt instanceof Date);
  assert.ok(current.endsAt.getTime() > auction.endsAt!.getTime());
}

async function testFinalizeIdempotency(adminId: string) {
  const user = await createUser('finalize-idempotency', 5);
  const auction = await createAuction({
    label: 'finalize-idempotency',
    createdByUserId: adminId,
    status: 'LIVE',
    endsInSeconds: -5,
    currentLeaderUserId: user.id,
    totalBids: 1,
    currentPriceCents: 2000,
  });

  const first = await finalizeAuctionIfDue(auction.id);
  const second = await finalizeAuctionIfDue(auction.id);
  const state = await getAuction(auction.id);

  assert.ok(first);
  assert.equal(first?.winnerUserId, user.id);
  assert.equal(second, null);
  assert.equal(state.status, 'FINALIZED');
  assert.equal(state.winnerUserId, user.id);
}

async function testRejectAfterEndedAndLazyFinalize(adminId: string) {
  const user = await createUser('reject-after-ended', 5);
  const auction = await createAuction({
    label: 'reject-after-ended',
    createdByUserId: adminId,
    status: 'LIVE',
    endsInSeconds: -2,
    currentLeaderUserId: user.id,
    totalBids: 1,
    currentPriceCents: 2000,
  });

  const challenger = await createUser('reject-after-ended-challenger', 5);
  const result = await placeBid({
    auctionId: auction.id,
    actorUserId: challenger.id,
    idempotencyKey: `reject-ended-${randomUUID()}`,
  });

  const state = await getAuction(auction.id);

  assert.equal(result.accepted, false);
  assert.equal(result.reasonCode, 'AUCTION_ENDED');
  assert.equal(state.status, 'FINALIZED');
  assert.equal(state.winnerUserId, user.id);
}

async function main() {
  resetRateLimitStore();
  const adminId = await getAdminId();

  await testExpiryBoundary(adminId);
  await testTimerExtensionCorrectness(adminId);
  await testIdempotencyConflict(adminId);
  await testAlreadyLeading(adminId);
  await testInsufficientCreditUnderConcurrency(adminId);
  await testNearBoundaryParallelExtension(adminId);
  await testFinalizeIdempotency(adminId);
  await testRejectAfterEndedAndLazyFinalize(adminId);

  console.log('Bid engine hardening tests passed');
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

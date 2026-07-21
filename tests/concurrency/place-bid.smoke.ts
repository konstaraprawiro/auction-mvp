import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { hash } from 'argon2';
import { PrismaClient } from '@prisma/client';

import { placeBid } from '@/server/bidding/service';

const prisma = new PrismaClient();

async function createTestUser(label: string) {
  const email = `${label}-${Date.now()}-${Math.random().toString(16).slice(2)}@example.com`;
  const passwordHash = await hash('TestPass123!');

  const user = await prisma.user.create({
    data: {
      email,
      name: label,
      emailVerified: new Date(),
      passwordHash,
      role: 'USER',
      status: 'ACTIVE',
      walletAccount: {
        create: {
          currentBalanceCredits: 10,
        },
      },
    },
    select: {
      id: true,
      email: true,
    },
  });

  return user;
}

async function createLiveTestAuction(label: string, createdByUserId: string) {
  const now = new Date();
  const startsAt = new Date(now.getTime() - 60_000);
  const endsAt = new Date(now.getTime() + 300_000);

  return prisma.auction.create({
    data: {
      slug: `${label}-${randomUUID()}`,
      title: `${label} auction`,
      description: `Concurrency test for ${label}`,
      retailPriceCents: 250000,
      startPriceCents: 1000,
      currentPriceCents: 1000,
      bidCostCredits: 1,
      priceIncrementCents: 1000,
      extensionWindowSeconds: 10,
      extensionSeconds: 10,
      status: 'LIVE',
      scheduledStartAt: startsAt,
      startedAt: startsAt,
      endsAt,
      createdByUserId,
    },
    select: {
      id: true,
      slug: true,
    },
  });
}

async function getAuctionState(auctionId: string) {
  return prisma.auction.findUniqueOrThrow({
    where: { id: auctionId },
    select: {
      id: true,
      totalBids: true,
      currentPriceCents: true,
      currentLeaderUserId: true,
      endsAt: true,
    },
  });
}

async function getWalletBalance(userId: string) {
  const wallet = await prisma.walletAccount.findUniqueOrThrow({
    where: { userId },
    select: { currentBalanceCredits: true },
  });

  return wallet.currentBalanceCredits;
}

async function getBidCount(auctionId: string) {
  return prisma.bid.count({ where: { auctionId } });
}

async function testDuplicateRequestReplay(adminUserId: string) {
  const user = await createTestUser('dup-replay-user');
  const auction = await createLiveTestAuction('dup-replay', adminUserId);
  const idempotencyKey = `dup-${randomUUID()}`;

  const first = await placeBid({ auctionId: auction.id, actorUserId: user.id, idempotencyKey });
  const second = await placeBid({ auctionId: auction.id, actorUserId: user.id, idempotencyKey });

  assert.equal(first.accepted, true);
  assert.equal(second.accepted, true);
  assert.equal(first.bidSeq, second.bidSeq);
  assert.equal(await getBidCount(auction.id), 1);
  assert.equal(await getWalletBalance(user.id), 9);
}

async function testDoubleClickParallel(adminUserId: string) {
  const user = await createTestUser('double-click-user');
  const auction = await createLiveTestAuction('double-click', adminUserId);
  const idempotencyKey = `parallel-${randomUUID()}`;

  const [first, second] = await Promise.all([
    placeBid({ auctionId: auction.id, actorUserId: user.id, idempotencyKey }),
    placeBid({ auctionId: auction.id, actorUserId: user.id, idempotencyKey }),
  ]);

  assert.equal(first.accepted, true);
  assert.equal(second.accepted, true);
  assert.equal(first.bidSeq, second.bidSeq);
  assert.equal(await getBidCount(auction.id), 1);
  assert.equal(await getWalletBalance(user.id), 9);
}

async function testParallelDifferentUsers(adminUserId: string) {
  const userA = await createTestUser('parallel-a');
  const userB = await createTestUser('parallel-b');
  const auction = await createLiveTestAuction('parallel-two-users', adminUserId);

  const [first, second] = await Promise.all([
    placeBid({ auctionId: auction.id, actorUserId: userA.id, idempotencyKey: `a-${randomUUID()}` }),
    placeBid({ auctionId: auction.id, actorUserId: userB.id, idempotencyKey: `b-${randomUUID()}` }),
  ]);

  assert.equal(first.accepted, true);
  assert.equal(second.accepted, true);
  assert.equal(await getBidCount(auction.id), 2);
  assert.equal(await getWalletBalance(userA.id), 9);
  assert.equal(await getWalletBalance(userB.id), 9);

  const state = await getAuctionState(auction.id);
  assert.equal(state.totalBids, 2);
  assert.equal(state.currentPriceCents, 3000);
  assert.ok(state.currentLeaderUserId === userA.id || state.currentLeaderUserId === userB.id);
  assert.ok(state.endsAt instanceof Date);
}

async function main() {
  const admin = await prisma.user.findUnique({ where: { email: 'admin@example.com' }, select: { id: true } });

  if (!admin) {
    throw new Error('Seed admin user not found. Run npm run db:seed first.');
  }

  await testDuplicateRequestReplay(admin.id);
  await testDoubleClickParallel(admin.id);
  await testParallelDifferentUsers(admin.id);

  console.log('Concurrency tests passed');
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

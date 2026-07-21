import { randomUUID } from 'node:crypto';

import { finalizeAuctionIfDue } from '@/server/admin/service';

import {
  assertInvariant,
  createFixtureUser,
  createLiveAuction,
  getAuctionStateBySlug,
  getSeedAdminId,
  getWalletByUserId,
  getWalletLedgerEntries,
  loginViaAuthJs,
  placeBid,
  prisma,
  sleep,
} from './helpers';

const RACE_ATTEMPTS = Number(process.env.RACE_ATTEMPTS ?? 8);
const POST_END_DELAY_MS = Number(process.env.POST_END_DELAY_MS ?? 100);

async function waitUntilExpired(slug: string, delayMs: number) {
  let snapshot = await getAuctionStateBySlug(slug);

  while (snapshot.endsAt) {
    const remainingMs = snapshot.endsAt.getTime() - Date.now();

    if (remainingMs <= -delayMs) {
      return remainingMs;
    }

    await sleep(Math.min(Math.max(remainingMs + delayMs, 25), 200));
    snapshot = await getAuctionStateBySlug(slug);
  }

  throw new Error(`Auction ${slug} has no endsAt`);
}

async function main() {
  console.log('Attack: Stale-state race during auction finalization');
  console.log('Profit motive: snipe an already-ended auction and steal the final winner state during lazy finalization timing.');

  const adminId = await getSeedAdminId();
  const leader = await createFixtureUser({
    label: 'abuse-profit-finalize-leader',
    credits: RACE_ATTEMPTS + 2,
  });
  const attacker = await createFixtureUser({
    label: 'abuse-profit-finalize-attacker',
    credits: 2,
  });
  const leaderSession = await loginViaAuthJs(leader.email, leader.password);
  const attackerSession = await loginViaAuthJs(attacker.email, attacker.password);

  const attempts: Array<Record<string, unknown>> = [];
  let exploitCount = 0;
  let finalizerErrorCount = 0;

  for (let index = 0; index < RACE_ATTEMPTS; index += 1) {
    const auction = await createLiveAuction({
      label: `abuse-profit-finalize-${index + 1}`,
      createdByUserId: adminId,
      endsInSeconds: 3,
    });

    const opener = await placeBid(auction.slug, leaderSession.jar, `finalize-open-${randomUUID()}`);
    assertInvariant(opener.body.accepted, `Leader opener failed on attempt ${index + 1}`);

    const attackerWalletBefore = await getWalletByUserId(attacker.id);
    const attackerLedgerBefore = await getWalletLedgerEntries({ userId: attacker.id, auctionId: auction.id });
    const leaderLedgerBefore = await getWalletLedgerEntries({ userId: leader.id, auctionId: auction.id });
    const remainingMsAtAttack = await waitUntilExpired(auction.slug, POST_END_DELAY_MS);

    const [finalizeSettled, attackSettled] = await Promise.allSettled([
      finalizeAuctionIfDue(auction.id),
      placeBid(auction.slug, attackerSession.jar, `finalize-race-${randomUUID()}`),
    ]);

    const finalizeResult = finalizeSettled.status === 'fulfilled'
      ? finalizeSettled.value
      : { error: finalizeSettled.reason instanceof Error ? finalizeSettled.reason.message : String(finalizeSettled.reason) };

    const attack = attackSettled.status === 'fulfilled'
      ? attackSettled.value
      : { status: 500, body: { accepted: false, reasonCode: 'REQUEST_FAILED', message: attackSettled.reason instanceof Error ? attackSettled.reason.message : String(attackSettled.reason) } };

    if (finalizeSettled.status === 'rejected') {
      finalizerErrorCount += 1;
    }

    const attackerWalletAfter = await getWalletByUserId(attacker.id);
    const attackerLedgerAfter = await getWalletLedgerEntries({ userId: attacker.id, auctionId: auction.id });
    const leaderLedgerAfter = await getWalletLedgerEntries({ userId: leader.id, auctionId: auction.id });
    const auctionAfter = await getAuctionStateBySlug(auction.slug);

    const exploitSucceeded =
      attack.body.accepted ||
      auctionAfter.currentLeaderUserId !== leader.id ||
      auctionAfter.winnerUserId !== leader.id ||
      attackerLedgerAfter.length !== attackerLedgerBefore.length ||
      attackerWalletAfter.currentBalanceCredits !== attackerWalletBefore.currentBalanceCredits;

    if (exploitSucceeded) {
      exploitCount += 1;
    }

    attempts.push({
      attempt: index + 1,
      auction: auction.slug,
      remainingMsAtAttack,
      finalizeResult,
      attack,
      attackerWalletBefore: attackerWalletBefore.currentBalanceCredits,
      attackerWalletAfter: attackerWalletAfter.currentBalanceCredits,
      attackerLedgerBefore: attackerLedgerBefore.length,
      attackerLedgerAfter: attackerLedgerAfter.length,
      leaderLedgerBefore: leaderLedgerBefore.length,
      leaderLedgerAfter: leaderLedgerAfter.length,
      auctionAfter: {
        totalBids: auctionAfter.totalBids,
        currentLeaderUserId: auctionAfter.currentLeaderUserId,
        winnerUserId: auctionAfter.winnerUserId,
        status: auctionAfter.status,
        finalizedAt: auctionAfter.finalizedAt?.toISOString() ?? null,
      },
      exploitSucceeded,
    });
  }

  console.log('Expected result: attacker cannot land a profitable post-expiry bid, cannot change currentLeader/winner after end, and cannot make the honest leader lose during finalization races.');
  console.log('Failure would look like: any accepted attacker bid after expiry, any attacker wallet debit/ledger entry around a rejected race, or final winner/currentLeader flipping to the attacker.');
  console.log(
    JSON.stringify(
      {
        leader,
        attacker,
        attempts,
        summary: {
          raceAttempts: RACE_ATTEMPTS,
          exploitCount,
          finalizerErrorCount,
          exploitationImpactIfSuccessful: {
            stolenWins: exploitCount,
            maxDirectCreditGainPerExploit: 0,
            maxAuctionValueImpactPerExploit: 'attacker can steal an ended auction without fair contest timing',
          },
        },
      },
      null,
      2,
    ),
  );

  assertInvariant(exploitCount === 0, `Finalize race produced ${exploitCount} exploitable winner flips`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

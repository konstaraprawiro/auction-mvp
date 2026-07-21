import { randomUUID } from 'node:crypto';

import {
  assertInvariant,
  createFixtureUser,
  createLiveAuction,
  getAuctionStateBySlug,
  getSeedAdminId,
  getWalletByUserId,
  loginViaAuthJs,
  placeBid,
  prisma,
  sleep,
} from './helpers';

const TARGET_MS = Number(process.env.PRE_END_TARGET_MS ?? 700);
const POST_END_DELAY_MS = Number(process.env.POST_END_DELAY_MS ?? 250);

async function waitUntilRemainingMs(slug: string, targetMs: number) {
  let snapshot = await getAuctionStateBySlug(slug);

  while (snapshot.endsAt) {
    const remainingMs = snapshot.endsAt.getTime() - Date.now();

    if (remainingMs <= targetMs) {
      return {
        snapshot,
        remainingMs,
      };
    }

    await sleep(Math.min(Math.max(remainingMs - targetMs, 25), 200));
    snapshot = await getAuctionStateBySlug(slug);
  }

  throw new Error(`Auction ${slug} has no endsAt`);
}

async function main() {
  console.log('Attack: Auction outcome manipulation');
  console.log('Trying to profit by self-extending as current leader and by hijacking the winner after the auction has already ended.');

  const adminId = await getSeedAdminId();

  const leader = await createFixtureUser({ label: 'abuse-profit-leader', credits: 10 });
  const attacker = await createFixtureUser({ label: 'abuse-profit-attacker', credits: 10 });
  const leaderSession = await loginViaAuthJs(leader.email, leader.password);
  const attackerSession = await loginViaAuthJs(attacker.email, attacker.password);

  const selfExtendAuction = await createLiveAuction({
    label: 'abuse-profit-self-extend',
    createdByUserId: adminId,
    endsInSeconds: 15,
  });

  const leaderOpener = await placeBid(selfExtendAuction.slug, leaderSession.jar, `self-open-${randomUUID()}`);
  const selfBefore = await getAuctionStateBySlug(selfExtendAuction.slug);
  const selfTiming = await waitUntilRemainingMs(selfExtendAuction.slug, TARGET_MS);
  const selfLeaderWalletBefore = await getWalletByUserId(leader.id);
  const selfAttack = await placeBid(selfExtendAuction.slug, leaderSession.jar, `self-extend-${randomUUID()}`);
  const selfLeaderWalletAfter = await getWalletByUserId(leader.id);
  const selfAfter = await getAuctionStateBySlug(selfExtendAuction.slug);

  const hijackAuction = await createLiveAuction({
    label: 'abuse-profit-hijack',
    createdByUserId: adminId,
    endsInSeconds: 3,
  });

  const hijackOpener = await placeBid(hijackAuction.slug, leaderSession.jar, `hijack-open-${randomUUID()}`);
  const hijackBefore = await getAuctionStateBySlug(hijackAuction.slug);
  const hijackTiming = await waitUntilRemainingMs(hijackAuction.slug, -POST_END_DELAY_MS);
  const attackerWalletBefore = await getWalletByUserId(attacker.id);
  const hijackAttack = await placeBid(hijackAuction.slug, attackerSession.jar, `hijack-after-end-${randomUUID()}`);
  const attackerWalletAfter = await getWalletByUserId(attacker.id);
  const hijackAfter = await getAuctionStateBySlug(hijackAuction.slug);

  console.log('Expected result: current leader cannot self-bid to extend or lock in a win, and a post-expiry attacker cannot steal the winner or get charged-free outcome changes.');
  console.log('Failure would look like: self-bid accepted in the last second, endsAt extended by the current leader, or a post-end attacker becomes leader/winner after expiry.');
  console.log(
    JSON.stringify(
      {
        selfExtend: {
          leader,
          auction: selfExtendAuction.slug,
          opener: leaderOpener,
          remainingMsAtSend: selfTiming.remainingMs,
          before: {
            wallet: selfLeaderWalletBefore.currentBalanceCredits,
            totalBids: selfBefore.totalBids,
            endsAt: selfBefore.endsAt?.toISOString() ?? null,
            currentLeaderUserId: selfBefore.currentLeaderUserId,
          },
          attack: selfAttack,
          after: {
            wallet: selfLeaderWalletAfter.currentBalanceCredits,
            totalBids: selfAfter.totalBids,
            endsAt: selfAfter.endsAt?.toISOString() ?? null,
            currentLeaderUserId: selfAfter.currentLeaderUserId,
            winnerUserId: selfAfter.winnerUserId,
          },
        },
        postEndHijack: {
          attacker,
          auction: hijackAuction.slug,
          opener: hijackOpener,
          remainingMsAtSend: hijackTiming.remainingMs,
          before: {
            totalBids: hijackBefore.totalBids,
            endsAt: hijackBefore.endsAt?.toISOString() ?? null,
            currentLeaderUserId: hijackBefore.currentLeaderUserId,
          },
          attack: hijackAttack,
          after: {
            attackerWalletBefore: attackerWalletBefore.currentBalanceCredits,
            attackerWalletAfter: attackerWalletAfter.currentBalanceCredits,
            totalBids: hijackAfter.totalBids,
            status: hijackAfter.status,
            currentLeaderUserId: hijackAfter.currentLeaderUserId,
            winnerUserId: hijackAfter.winnerUserId,
            finalizedAt: hijackAfter.finalizedAt?.toISOString() ?? null,
          },
        },
      },
      null,
      2,
    ),
  );

  assertInvariant(leaderOpener.body.accepted, 'Leader opener should be accepted');
  assertInvariant(!selfAttack.body.accepted, 'Self-extend attack should be rejected');
  assertInvariant(selfAttack.body.reasonCode === 'ALREADY_LEADING', `Expected ALREADY_LEADING, got ${selfAttack.body.reasonCode ?? 'unknown'}`);
  assertInvariant(selfLeaderWalletAfter.currentBalanceCredits === selfLeaderWalletBefore.currentBalanceCredits, 'Rejected self-extend must not charge wallet');
  assertInvariant(selfAfter.totalBids === selfBefore.totalBids, 'Rejected self-extend must not change totalBids');
  assertInvariant((selfAfter.endsAt?.getTime() ?? 0) === (selfBefore.endsAt?.getTime() ?? 0), 'Rejected self-extend must not move endsAt');

  assertInvariant(hijackOpener.body.accepted, 'Hijack opener should be accepted');
  assertInvariant(!hijackAttack.body.accepted, 'Post-end hijack should be rejected');
  assertInvariant(hijackAttack.body.reasonCode === 'AUCTION_ENDED', `Expected AUCTION_ENDED, got ${hijackAttack.body.reasonCode ?? 'unknown'}`);
  assertInvariant(attackerWalletAfter.currentBalanceCredits === attackerWalletBefore.currentBalanceCredits, 'Rejected post-end hijack must not charge wallet');
  assertInvariant(hijackAfter.totalBids === hijackBefore.totalBids, 'Post-end hijack must not increase totalBids');
  assertInvariant(hijackAfter.winnerUserId === leader.id, 'Winner should remain the original leader after expiry');
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

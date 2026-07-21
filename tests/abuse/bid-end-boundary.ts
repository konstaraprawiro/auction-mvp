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

const PRE_END_TARGET_MS = Number(process.env.PRE_END_TARGET_MS ?? 700);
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

  throw new Error(`Auction ${slug} has no endsAt timestamp`);
}

async function main() {
  console.log('Attack: Bid at auction end boundary');
  console.log('Trying to break: LIVE/ENDED transition correctness, final-second extension logic, lazy finalization, and wallet charging at expiry boundaries.');

  const adminId = await getSeedAdminId();
  const opener = await createFixtureUser({ label: 'abuse-boundary-opener', credits: 10 });
  const challenger = await createFixtureUser({ label: 'abuse-boundary-challenger', credits: 10 });
  const openerSession = await loginViaAuthJs(opener.email, opener.password);
  const challengerSession = await loginViaAuthJs(challenger.email, challenger.password);

  const insideAuction = await createLiveAuction({
    label: 'abuse-boundary-inside',
    createdByUserId: adminId,
    endsInSeconds: 15,
  });

  const openingBid = await placeBid(insideAuction.slug, openerSession.jar, `boundary-open-${Date.now()}`);
  const beforeInside = await getAuctionStateBySlug(insideAuction.slug);
  const insideTiming = await waitUntilRemainingMs(insideAuction.slug, PRE_END_TARGET_MS);
  const insideBeforeWallet = await getWalletByUserId(challenger.id);
  const insideResult = await placeBid(insideAuction.slug, challengerSession.jar, `boundary-inside-${Date.now()}`);
  const insideAfterWallet = await getWalletByUserId(challenger.id);
  const insideAfter = await getAuctionStateBySlug(insideAuction.slug);

  const outsideAuction = await createLiveAuction({
    label: 'abuse-boundary-outside',
    createdByUserId: adminId,
    endsInSeconds: 3,
  });

  const outsideOpeningBid = await placeBid(outsideAuction.slug, openerSession.jar, `boundary-open-outside-${Date.now()}`);
  const outsideBeforeWallet = await getWalletByUserId(challenger.id);
  const outsideTiming = await waitUntilRemainingMs(outsideAuction.slug, -POST_END_DELAY_MS);
  const outsideResult = await placeBid(outsideAuction.slug, challengerSession.jar, `boundary-outside-${Date.now()}`);
  const outsideAfterWallet = await getWalletByUserId(challenger.id);
  const outsideAfter = await getAuctionStateBySlug(outsideAuction.slug);

  console.log('Expected result:');
  console.log('- inside-window attack: accepted before expiry, totalBids increments, challenger charged once, and endsAt extends forward.');
  console.log('- after-end attack: rejected with AUCTION_ENDED, challenger not charged, and auction becomes ENDED/FINALIZED on read.');
  console.log('Failure would look like: accepted bid after expiry without proper extension/finalization, wallet charged on rejected after-end bid, or inconsistent totalBids/currentLeader state around the boundary.');
  console.log(
    JSON.stringify(
      {
        fixture: {
          opener,
          challenger,
          insideAuction: insideAuction.slug,
          outsideAuction: outsideAuction.slug,
        },
        insideWindow: {
          openingBid,
          remainingMsAtSend: insideTiming.remainingMs,
          beforeEndsAt: beforeInside.endsAt?.toISOString() ?? null,
          beforeTotalBids: beforeInside.totalBids,
          challengerWalletBefore: insideBeforeWallet.currentBalanceCredits,
          result: insideResult,
          challengerWalletAfter: insideAfterWallet.currentBalanceCredits,
          afterEndsAt: insideAfter.endsAt?.toISOString() ?? null,
          afterTotalBids: insideAfter.totalBids,
          afterLeader: insideAfter.currentLeaderUserId,
        },
        afterEnd: {
          openingBid: outsideOpeningBid,
          remainingMsAtSend: outsideTiming.remainingMs,
          challengerWalletBefore: outsideBeforeWallet.currentBalanceCredits,
          result: outsideResult,
          challengerWalletAfter: outsideAfterWallet.currentBalanceCredits,
          afterStatus: outsideAfter.status,
          afterEndsAt: outsideAfter.endsAt?.toISOString() ?? null,
          afterTotalBids: outsideAfter.totalBids,
          afterLeader: outsideAfter.currentLeaderUserId,
        },
      },
      null,
      2,
    ),
  );

  assertInvariant(openingBid.body.accepted, 'Opening bid for inside-window case should be accepted');
  assertInvariant(insideResult.body.accepted, 'Inside-window challenger bid should be accepted');
  assertInvariant(insideAfterWallet.currentBalanceCredits === insideBeforeWallet.currentBalanceCredits - 1, 'Inside-window challenger should be charged exactly 1 credit');
  assertInvariant(insideAfter.totalBids === beforeInside.totalBids + 1, 'Inside-window totalBids should increment by 1');
  assertInvariant(Boolean(beforeInside.endsAt) && Boolean(insideAfter.endsAt), 'Inside-window endsAt should exist before and after');
  assertInvariant((insideAfter.endsAt?.getTime() ?? 0) > (beforeInside.endsAt?.getTime() ?? 0), 'Inside-window bid should extend endsAt');

  assertInvariant(outsideOpeningBid.body.accepted, 'Opening bid for after-end case should be accepted');
  assertInvariant(!outsideResult.body.accepted, 'After-end challenger bid should be rejected');
  assertInvariant(outsideResult.body.reasonCode === 'AUCTION_ENDED', `Expected AUCTION_ENDED, got ${outsideResult.body.reasonCode ?? 'unknown'}`);
  assertInvariant(outsideAfterWallet.currentBalanceCredits === outsideBeforeWallet.currentBalanceCredits, 'After-end challenger should not be charged');
  assertInvariant(outsideAfter.totalBids === 1, `After-end totalBids should stay 1, got ${outsideAfter.totalBids}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

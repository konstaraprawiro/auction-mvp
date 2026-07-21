import {
  assertInvariant,
  countByOutcome,
  createFixtureUser,
  createLiveAuction,
  getAuctionStateBySlug,
  getSeedAdminId,
  getWalletByUserId,
  loginViaAuthJs,
  placeBid,
  prisma,
} from './helpers';

const ATTACK_REQUESTS = Number(process.env.ATTACK_REQUESTS ?? 50);

async function main() {
  console.log('Attack: Parallel bid storm');
  console.log('Trying to break: race handling, wallet consistency, self-bid guard, and rate limiting with 50 parallel bid attempts from one account.');

  const adminId = await getSeedAdminId();
  const attacker = await createFixtureUser({
    label: 'abuse-parallel',
    credits: ATTACK_REQUESTS + 5,
  });
  const auction = await createLiveAuction({
    label: 'abuse-parallel-live',
    createdByUserId: adminId,
    endsInSeconds: 300,
  });
  const session = await loginViaAuthJs(attacker.email, attacker.password);

  const beforeWallet = await getWalletByUserId(attacker.id);
  const beforeAuction = await getAuctionStateBySlug(auction.slug);

  const results = await Promise.all(
    Array.from({ length: ATTACK_REQUESTS }, (_, index) =>
      placeBid(auction.slug, session.jar, `parallel-${Date.now()}-${index + 1}`),
    ),
  );

  const afterWallet = await getWalletByUserId(attacker.id);
  const afterAuction = await getAuctionStateBySlug(auction.slug);

  const acceptedCount = results.filter((result) => result.body.accepted).length;
  const walletDebit = beforeWallet.currentBalanceCredits - afterWallet.currentBalanceCredits;
  const bidDelta = afterAuction.totalBids - beforeAuction.totalBids;
  const outcomes = countByOutcome(results);

  console.log('Expected result: at most 1 accepted bid, wallet debit at most 1 credit, total bids increase at most 1, and no negative balance.');
  console.log('Failure would look like: >1 accepted bid, wallet debit >1, totalBids >1, or negative balance after the storm.');
  console.log(
    JSON.stringify(
      {
        fixture: {
          attacker,
          auctionSlug: auction.slug,
        },
        before: {
          wallet: beforeWallet.currentBalanceCredits,
          totalBids: beforeAuction.totalBids,
          currentPriceCents: beforeAuction.currentPriceCents,
        },
        summary: {
          acceptedCount,
          walletDebit,
          bidDelta,
          outcomes,
        },
        after: {
          wallet: afterWallet.currentBalanceCredits,
          totalBids: afterAuction.totalBids,
          currentPriceCents: afterAuction.currentPriceCents,
          currentLeaderUserId: afterAuction.currentLeaderUserId,
        },
      },
      null,
      2,
    ),
  );

  assertInvariant(acceptedCount <= 1, `Expected <= 1 accepted bid, got ${acceptedCount}`);
  assertInvariant(walletDebit <= 1, `Wallet was debited ${walletDebit} times`);
  assertInvariant(bidDelta <= 1, `Auction totalBids increased by ${bidDelta}`);
  assertInvariant(afterWallet.currentBalanceCredits >= 0, 'Wallet balance went negative');
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

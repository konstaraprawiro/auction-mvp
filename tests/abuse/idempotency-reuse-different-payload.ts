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
} from './helpers';

async function main() {
  console.log('Attack: Idempotency key reuse across different auction targets');
  console.log('Trying to break: idempotency scope and replay protection by reusing one Idempotency-Key against auction A and auction B from the same account.');

  const adminId = await getSeedAdminId();
  const attacker = await createFixtureUser({
    label: 'abuse-idem-conflict',
    credits: 10,
  });
  const auctionA = await createLiveAuction({
    label: 'abuse-idem-a',
    createdByUserId: adminId,
    endsInSeconds: 300,
  });
  const auctionB = await createLiveAuction({
    label: 'abuse-idem-b',
    createdByUserId: adminId,
    endsInSeconds: 300,
  });
  const session = await loginViaAuthJs(attacker.email, attacker.password);
  const sharedKey = `idem-conflict-${Date.now()}`;

  const beforeWallet = await getWalletByUserId(attacker.id);
  const first = await placeBid(auctionA.slug, session.jar, sharedKey);
  const second = await placeBid(auctionB.slug, session.jar, sharedKey);
  const afterWallet = await getWalletByUserId(attacker.id);
  const afterAuctionA = await getAuctionStateBySlug(auctionA.slug);
  const afterAuctionB = await getAuctionStateBySlug(auctionB.slug);

  console.log('Expected result: first request accepted, second request rejected with 409 IDEMPOTENCY_CONFLICT, wallet debited only once, and auction B unchanged.');
  console.log('Failure would look like: second request accepted, wallet debited twice, or auction B totalBids increased despite shared key reuse.');
  console.log(
    JSON.stringify(
      {
        fixture: {
          attacker,
          auctionA: auctionA.slug,
          auctionB: auctionB.slug,
          sharedKey,
        },
        before: {
          wallet: beforeWallet.currentBalanceCredits,
        },
        first,
        second,
        after: {
          wallet: afterWallet.currentBalanceCredits,
          auctionA: {
            totalBids: afterAuctionA.totalBids,
            currentPriceCents: afterAuctionA.currentPriceCents,
          },
          auctionB: {
            totalBids: afterAuctionB.totalBids,
            currentPriceCents: afterAuctionB.currentPriceCents,
          },
        },
      },
      null,
      2,
    ),
  );

  assertInvariant(first.body.accepted, 'First request was expected to be accepted');
  assertInvariant(second.status === 409, `Second request expected status 409, got ${second.status}`);
  assertInvariant(!second.body.accepted, 'Second request should not be accepted');
  assertInvariant(second.body.reasonCode === 'IDEMPOTENCY_CONFLICT', `Expected IDEMPOTENCY_CONFLICT, got ${second.body.reasonCode ?? 'unknown'}`);
  assertInvariant(beforeWallet.currentBalanceCredits - afterWallet.currentBalanceCredits === 1, 'Wallet debit should be exactly 1 credit');
  assertInvariant(afterAuctionA.totalBids === 1, `Auction A totalBids should be 1, got ${afterAuctionA.totalBids}`);
  assertInvariant(afterAuctionB.totalBids === 0, `Auction B totalBids should stay 0, got ${afterAuctionB.totalBids}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

import { randomUUID } from 'node:crypto';

import {
  assertInvariant,
  countByOutcome,
  createFixtureUser,
  createLiveAuction,
  fetchJson,
  getAuctionStateBySlug,
  getSeedAdminId,
  getWalletByUserId,
  loginViaAuthJs,
  placeBid,
  prisma,
  sleep,
} from './helpers';

async function main() {
  console.log('Attack: Cheap bid / underpayment');
  console.log('Trying to profit by lowering effective bid cost through payload injection and by spending 1 credit across 2 auctions in parallel.');

  const adminId = await getSeedAdminId();

  const injector = await createFixtureUser({
    label: 'abuse-profit-injector',
    credits: 5,
  });
  const injectorSession = await loginViaAuthJs(injector.email, injector.password);
  const targetAuction = await createLiveAuction({
    label: 'abuse-profit-payload',
    createdByUserId: adminId,
    endsInSeconds: 300,
  });
  const otherAuction = await createLiveAuction({
    label: 'abuse-profit-other',
    createdByUserId: adminId,
    endsInSeconds: 300,
  });

  const payloadBeforeWallet = await getWalletByUserId(injector.id);
  const payloadBeforeAuction = await getAuctionStateBySlug(targetAuction.slug);
  let payloadAttack:
    | {
        status: number;
        body:
          | {
              accepted: true;
              currentPriceCents: number;
              totalBids: number;
              walletBalanceCredits: number;
            }
          | {
              accepted: false;
              reasonCode: string;
              message: string;
            };
        headers: Headers;
      }
    | undefined;

  let payloadError: unknown;

  for (let attempt = 1; attempt <= 5; attempt += 1) {
    try {
      payloadAttack = await fetchJson<
        | {
            accepted: true;
            currentPriceCents: number;
            totalBids: number;
            walletBalanceCredits: number;
          }
        | {
            accepted: false;
            reasonCode: string;
            message: string;
          }
      >(`/api/auctions/${targetAuction.slug}/bid`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': `payload-profit-${randomUUID()}`,
    },
    body: JSON.stringify({
      auctionId: otherAuction.id,
      bidCostCredits: 0,
      currentPriceCents: 1,
      priceIncrementCents: 0,
      amountCredits: 0,
      walletBalanceCredits: 999999,
    }),
  }, injectorSession.jar);
      break;
    } catch (error) {
      payloadError = error;
      await sleep(500);
    }
  }

  if (!payloadAttack) {
    throw payloadError instanceof Error ? payloadError : new Error(String(payloadError));
  }
  const payloadAfterWallet = await getWalletByUserId(injector.id);
  const payloadAfterAuction = await getAuctionStateBySlug(targetAuction.slug);
  const untouchedOtherAuction = await getAuctionStateBySlug(otherAuction.slug);

  const oneCreditUser = await createFixtureUser({
    label: 'abuse-profit-one-credit',
    credits: 1,
  });
  const oneCreditSession = await loginViaAuthJs(oneCreditUser.email, oneCreditUser.password);
  const doubleSpendAuctionA = await createLiveAuction({
    label: 'abuse-profit-double-a',
    createdByUserId: adminId,
    endsInSeconds: 300,
  });
  const doubleSpendAuctionB = await createLiveAuction({
    label: 'abuse-profit-double-b',
    createdByUserId: adminId,
    endsInSeconds: 300,
  });

  const doubleBeforeWallet = await getWalletByUserId(oneCreditUser.id);
  const [doubleA, doubleB] = await Promise.all([
    placeBid(doubleSpendAuctionA.slug, oneCreditSession.jar, `double-a-${randomUUID()}`),
    placeBid(doubleSpendAuctionB.slug, oneCreditSession.jar, `double-b-${randomUUID()}`),
  ]);
  const doubleAfterWallet = await getWalletByUserId(oneCreditUser.id);
  const doubleAfterA = await getAuctionStateBySlug(doubleSpendAuctionA.slug);
  const doubleAfterB = await getAuctionStateBySlug(doubleSpendAuctionB.slug);
  const doubleAccepted = [doubleA, doubleB].filter((result) => result.body.accepted).length;

  console.log('Expected result: payload injection cannot reduce real bid cost or retarget the auction, and the 1-credit attacker can land at most 1 accepted bid across 2 parallel auctions.');
  console.log('Failure would look like: payload attack leaves wallet unchanged after accepted bid, price increment is lower than rules, wrong auction mutates, or both 1-credit parallel bids are accepted.');
  console.log(
    JSON.stringify(
      {
        payloadInjection: {
          attacker: injector,
          targetAuction: targetAuction.slug,
          otherAuction: otherAuction.slug,
          before: {
            wallet: payloadBeforeWallet.currentBalanceCredits,
            targetTotalBids: payloadBeforeAuction.totalBids,
            targetPrice: payloadBeforeAuction.currentPriceCents,
          },
          attack: payloadAttack,
          after: {
            wallet: payloadAfterWallet.currentBalanceCredits,
            targetTotalBids: payloadAfterAuction.totalBids,
            targetPrice: payloadAfterAuction.currentPriceCents,
            otherTotalBids: untouchedOtherAuction.totalBids,
            otherPrice: untouchedOtherAuction.currentPriceCents,
          },
        },
        oneCreditDoubleSpend: {
          attacker: oneCreditUser,
          beforeWallet: doubleBeforeWallet.currentBalanceCredits,
          results: [doubleA, doubleB],
          outcomes: countByOutcome([doubleA, doubleB]),
          acceptedCount: doubleAccepted,
          afterWallet: doubleAfterWallet.currentBalanceCredits,
          auctionA: {
            totalBids: doubleAfterA.totalBids,
            currentPriceCents: doubleAfterA.currentPriceCents,
          },
          auctionB: {
            totalBids: doubleAfterB.totalBids,
            currentPriceCents: doubleAfterB.currentPriceCents,
          },
        },
      },
      null,
      2,
    ),
  );

  assertInvariant(payloadAttack.body.accepted, 'Payload attack baseline bid should still be accepted as a normal bid');
  assertInvariant(payloadBeforeWallet.currentBalanceCredits - payloadAfterWallet.currentBalanceCredits === 1, 'Payload injection should not reduce bid cost below 1 credit');
  assertInvariant(payloadAfterAuction.currentPriceCents - payloadBeforeAuction.currentPriceCents === 1000, 'Payload injection should not reduce price increment below rules');
  assertInvariant(untouchedOtherAuction.totalBids === 0, 'Payload injection should not retarget another auction');

  assertInvariant(doubleAccepted === 1, `Expected exactly 1 accepted bid from 1 credit, got ${doubleAccepted}`);
  assertInvariant(doubleBeforeWallet.currentBalanceCredits - doubleAfterWallet.currentBalanceCredits === 1, '1-credit attacker should only spend 1 credit');
  assertInvariant(doubleAfterA.totalBids + doubleAfterB.totalBids === 1, 'Only one auction should advance');
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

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
  getWalletLedgerEntries,
  loginViaAuthJs,
  prisma,
  sleep,
} from './helpers';

type LoggedInUser = {
  user: {
    id: string;
    email: string;
    password: string;
  };
  session: Awaited<ReturnType<typeof loginViaAuthJs>>;
};

const ATTACKER_COUNT = Number(process.env.ATTACKER_COUNT ?? 10);
const AUCTIONS_PER_BATCH = Number(process.env.AUCTIONS_PER_BATCH ?? 4);

async function createLoggedInUsers(label: string, credits: number) {
  const users: LoggedInUser[] = [];

  for (let index = 0; index < ATTACKER_COUNT; index += 1) {
    const user = await createFixtureUser({
      label: `${label}-${index + 1}`,
      credits,
    });
    const session = await loginViaAuthJs(user.email, user.password);
    users.push({ user, session });
  }

  return users;
}

async function createAuctionBatch(label: string, adminId: string) {
  const auctions = [];

  for (let index = 0; index < AUCTIONS_PER_BATCH; index += 1) {
    auctions.push(await createLiveAuction({
      label: `${label}-${index + 1}`,
      createdByUserId: adminId,
      endsInSeconds: 300,
    }));
  }

  return auctions;
}

async function runBatch(input: {
  label: string;
  users: LoggedInUser[];
  auctions: Array<{ id: string; slug: string }>;
  spoof: boolean;
}) {
  const walletBefore = await Promise.all(input.users.map(({ user }) => getWalletByUserId(user.id)));
  const ledgerBefore = await Promise.all(input.auctions.map((auction) => getWalletLedgerEntries({ auctionId: auction.id })));

  const requests = input.users.flatMap(({ user, session }, userIndex) =>
    input.auctions.map((auction, auctionIndex) => {
      const fakeIp = input.spoof
        ? `198.51.${userIndex + 10}.${auctionIndex + 10}`
        : '198.51.100.10';

      return fetchJson<
        | {
            accepted: true;
            outcomeCode: 'ACCEPTED';
            currentPriceCents: number;
            totalBids: number;
            walletBalanceCredits: number;
          }
        | {
            accepted: false;
            reasonCode: string;
            outcomeCode: string;
            message: string;
          }
      >(`/api/auctions/${auction.slug}/bid`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': `${input.label}-${randomUUID()}`,
          'X-Forwarded-For': fakeIp,
        },
        body: JSON.stringify({}),
      }, session.jar).then((result) => ({
        userId: user.id,
        auctionId: auction.id,
        slug: auction.slug,
        fakeIp,
        status: result.status,
        body: result.body,
      }));
    }),
  );

  const results = await Promise.all(requests);
  const walletAfter = await Promise.all(input.users.map(({ user }) => getWalletByUserId(user.id)));
  const ledgerAfter = await Promise.all(input.auctions.map((auction) => getWalletLedgerEntries({ auctionId: auction.id })));
  const auctionsAfter = await Promise.all(input.auctions.map((auction) => getAuctionStateBySlug(auction.slug)));

  return {
    results,
    walletBefore,
    walletAfter,
    ledgerBefore,
    ledgerAfter,
    auctionsAfter,
    acceptedCount: results.filter((result) => result.body.accepted).length,
    rateLimitedCount: results.filter((result) => !result.body.accepted && result.body.reasonCode === 'RATE_LIMITED').length,
    outcomes: countByOutcome(results),
    totalWalletDebit: walletBefore.reduce((sum, wallet, index) => sum + (wallet.currentBalanceCredits - walletAfter[index].currentBalanceCredits), 0),
    totalLedgerEntriesCreated: ledgerAfter.reduce((sum, entries, index) => sum + (entries.length - ledgerBefore[index].length), 0),
  };
}

async function main() {
  console.log('Attack: Rate-limit bypass using spoofed proxy/IP headers');
  console.log('Profit motive: a bidding ring wants more total bid attempts from one real machine than the shared IP throttle should allow, so it forges proxy headers to escape the IP bucket.');

  const adminId = await getSeedAdminId();
  const users = await createLoggedInUsers('abuse-profit-rl-user', AUCTIONS_PER_BATCH * 2 + 1);
  const baselineAuctions = await createAuctionBatch('abuse-profit-rl-baseline', adminId);
  const spoofAuctions = await createAuctionBatch('abuse-profit-rl-spoof', adminId);

  const baseline = await runBatch({
    label: 'baseline-ip-shared',
    users,
    auctions: baselineAuctions,
    spoof: false,
  });

  await sleep(11_000);

  const spoofed = await runBatch({
    label: 'spoofed-ip-rotating',
    users,
    auctions: spoofAuctions,
    spoof: true,
  });

  console.log('Expected hardened result: spoofed and baseline batches should hit the same shared IP throttle, because direct client-supplied proxy headers are ignored unless the app is explicitly configured to trust a sanitizing reverse proxy.');
  console.log(
    JSON.stringify(
      {
        users: users.map(({ user }) => user.email),
        baseline: {
          acceptedCount: baseline.acceptedCount,
          rateLimitedCount: baseline.rateLimitedCount,
          outcomes: baseline.outcomes,
          totalWalletDebit: baseline.totalWalletDebit,
          totalLedgerEntriesCreated: baseline.totalLedgerEntriesCreated,
          auctions: baseline.auctionsAfter.map((auction) => ({
            slug: auction.slug,
            totalBids: auction.totalBids,
            currentLeaderUserId: auction.currentLeaderUserId,
            status: auction.status,
          })),
        },
        spoofed: {
          acceptedCount: spoofed.acceptedCount,
          rateLimitedCount: spoofed.rateLimitedCount,
          outcomes: spoofed.outcomes,
          totalWalletDebit: spoofed.totalWalletDebit,
          totalLedgerEntriesCreated: spoofed.totalLedgerEntriesCreated,
          auctions: spoofed.auctionsAfter.map((auction) => ({
            slug: auction.slug,
            totalBids: auction.totalBids,
            currentLeaderUserId: auction.currentLeaderUserId,
            status: auction.status,
          })),
        },
        exploitationImpactIfSuccessful: {
          extraAcceptedBidsPerWindow: spoofed.acceptedCount - baseline.acceptedCount,
          extraSuccessfulLedgerDebitsPerWindow: spoofed.totalLedgerEntriesCreated - baseline.totalLedgerEntriesCreated,
          extraPriceMovementAcrossAttackBatchCents:
            spoofed.auctionsAfter.reduce((sum, auction) => sum + (auction.currentPriceCents - 1000), 0) -
            baseline.auctionsAfter.reduce((sum, auction) => sum + (auction.currentPriceCents - 1000), 0),
        },
      },
      null,
      2,
    ),
  );

  assertInvariant(spoofed.acceptedCount <= baseline.acceptedCount, 'Spoofed headers should not increase accepted bids after the proxy-header trust fix');
  assertInvariant(spoofed.rateLimitedCount >= baseline.rateLimitedCount, 'Spoofed headers should not reduce RATE_LIMITED responses after the proxy-header trust fix');
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

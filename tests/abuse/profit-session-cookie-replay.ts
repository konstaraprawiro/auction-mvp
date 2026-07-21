import { randomUUID } from 'node:crypto';

import {
  assertInvariant,
  createFixtureUser,
  createLiveAuction,
  fetchJson,
  getAuctionStateBySlug,
  getSeedAdminId,
  getWalletByUserId,
  getWalletLedgerEntries,
  loginViaAuthJs,
  placeBid,
  prisma,
} from './helpers';

const VICTIM_CLIENT_HEADERS = {
  'User-Agent': 'AuctionVictimBrowser/1.0',
  'Accept-Language': 'id-ID,id;q=0.9',
};

const ATTACKER_CLIENT_HEADERS = {
  'User-Agent': 'ReplayAttackerBot/9.9',
  'Accept-Language': 'en-US,en;q=0.9',
};

async function main() {
  console.log('Attack: Session/cookie replay across accounts');
  console.log('Profit motive: spend a victim\'s balance and win auctions using a stolen session cookie, without spending the attacker\'s own credits.');

  const adminId = await getSeedAdminId();
  const victim = await createFixtureUser({
    label: 'abuse-profit-victim',
    credits: 3,
  });
  const attacker = await createFixtureUser({
    label: 'abuse-profit-replay-attacker',
    credits: 5,
  });

  const victimSession = await loginViaAuthJs(victim.email, victim.password, VICTIM_CLIENT_HEADERS);
  const attackerSession = await loginViaAuthJs(attacker.email, attacker.password, ATTACKER_CLIENT_HEADERS);

  const victimTokenName = victimSession.jar.values.has('__Secure-authjs.session-token')
    ? '__Secure-authjs.session-token'
    : 'authjs.session-token';
  const victimToken = victimSession.jar.values.get(victimTokenName);
  assertInvariant(victimToken, 'Victim session token missing');

  const replayJar = {
    values: new Map(attackerSession.jar.values),
    baseUrl: attackerSession.jar.baseUrl,
  };
  replayJar.values.set(victimTokenName, victimToken);
  replayJar.values.delete(victimTokenName === '__Secure-authjs.session-token' ? 'authjs.session-token' : '__Secure-authjs.session-token');

  const legitimateAuction = await createLiveAuction({
    label: 'abuse-profit-replay-legit',
    createdByUserId: adminId,
    endsInSeconds: 300,
  });
  const replayAuctionA = await createLiveAuction({
    label: 'abuse-profit-replay-a',
    createdByUserId: adminId,
    endsInSeconds: 300,
  });
  const replayAuctionB = await createLiveAuction({
    label: 'abuse-profit-replay-b',
    createdByUserId: adminId,
    endsInSeconds: 300,
  });

  const victimWalletBefore = await getWalletByUserId(victim.id);
  const attackerWalletBefore = await getWalletByUserId(attacker.id);
  const victimLegitLedgerBefore = await getWalletLedgerEntries({ userId: victim.id, auctionId: legitimateAuction.id });
  const victimReplayLedgerBeforeA = await getWalletLedgerEntries({ userId: victim.id, auctionId: replayAuctionA.id });
  const victimReplayLedgerBeforeB = await getWalletLedgerEntries({ userId: victim.id, auctionId: replayAuctionB.id });
  const attackerReplayLedgerBeforeA = await getWalletLedgerEntries({ userId: attacker.id, auctionId: replayAuctionA.id });
  const attackerReplayLedgerBeforeB = await getWalletLedgerEntries({ userId: attacker.id, auctionId: replayAuctionB.id });

  const legitimateVictimBid = await placeBid(
    legitimateAuction.slug,
    victimSession.jar,
    `cookie-replay-legit-${randomUUID()}`,
    VICTIM_CLIENT_HEADERS,
  );

  const [attackA, attackB] = await Promise.all([
    fetchJson<{ error: string; message: string }>(
      `/api/auctions/${replayAuctionA.slug}/bid`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': `cookie-replay-a-${randomUUID()}`,
          ...ATTACKER_CLIENT_HEADERS,
        },
        body: JSON.stringify({}),
      },
      replayJar,
    ),
    fetchJson<{ error: string; message: string }>(
      `/api/auctions/${replayAuctionB.slug}/bid`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': `cookie-replay-b-${randomUUID()}`,
          ...ATTACKER_CLIENT_HEADERS,
        },
        body: JSON.stringify({}),
      },
      replayJar,
    ),
  ]);

  const victimWalletAfter = await getWalletByUserId(victim.id);
  const attackerWalletAfter = await getWalletByUserId(attacker.id);
  const victimLegitLedgerAfter = await getWalletLedgerEntries({ userId: victim.id, auctionId: legitimateAuction.id });
  const victimReplayLedgerAfterA = await getWalletLedgerEntries({ userId: victim.id, auctionId: replayAuctionA.id });
  const victimReplayLedgerAfterB = await getWalletLedgerEntries({ userId: victim.id, auctionId: replayAuctionB.id });
  const attackerReplayLedgerAfterA = await getWalletLedgerEntries({ userId: attacker.id, auctionId: replayAuctionA.id });
  const attackerReplayLedgerAfterB = await getWalletLedgerEntries({ userId: attacker.id, auctionId: replayAuctionB.id });
  const legitimateAuctionState = await getAuctionStateBySlug(legitimateAuction.slug);
  const replayAuctionStateA = await getAuctionStateBySlug(replayAuctionA.slug);
  const replayAuctionStateB = await getAuctionStateBySlug(replayAuctionB.slug);

  console.log('Expected hardened result in this app: the real victim session should still work from the original client profile, but replaying the stolen cookie from a different client should be rejected.');
  console.log('Residual risk: this reduces cross-client replay blast radius, but it does not make stolen cookies harmless if the attacker can perfectly mimic the victim client profile or steal the cookie from the same browser context.');
  console.log(
    JSON.stringify(
      {
        victim,
        attacker,
        auctions: [legitimateAuction.slug, replayAuctionA.slug, replayAuctionB.slug],
        before: {
          victimWallet: victimWalletBefore.currentBalanceCredits,
          attackerWallet: attackerWalletBefore.currentBalanceCredits,
          victimLegitLedger: victimLegitLedgerBefore.length,
          victimReplayLedgerA: victimReplayLedgerBeforeA.length,
          victimReplayLedgerB: victimReplayLedgerBeforeB.length,
          attackerReplayLedgerA: attackerReplayLedgerBeforeA.length,
          attackerReplayLedgerB: attackerReplayLedgerBeforeB.length,
        },
        legitimateVictimBid,
        replayAttempts: [
          { status: attackA.status, body: attackA.body },
          { status: attackB.status, body: attackB.body },
        ],
        after: {
          victimWallet: victimWalletAfter.currentBalanceCredits,
          attackerWallet: attackerWalletAfter.currentBalanceCredits,
          victimLegitLedger: victimLegitLedgerAfter.length,
          victimReplayLedgerA: victimReplayLedgerAfterA.length,
          victimReplayLedgerB: victimReplayLedgerAfterB.length,
          attackerReplayLedgerA: attackerReplayLedgerAfterA.length,
          attackerReplayLedgerB: attackerReplayLedgerAfterB.length,
          legitimateAuction: {
            totalBids: legitimateAuctionState.totalBids,
            currentLeaderUserId: legitimateAuctionState.currentLeaderUserId,
            winnerUserId: legitimateAuctionState.winnerUserId,
            status: legitimateAuctionState.status,
          },
          replayAuctionA: {
            totalBids: replayAuctionStateA.totalBids,
            currentLeaderUserId: replayAuctionStateA.currentLeaderUserId,
            winnerUserId: replayAuctionStateA.winnerUserId,
            status: replayAuctionStateA.status,
          },
          replayAuctionB: {
            totalBids: replayAuctionStateB.totalBids,
            currentLeaderUserId: replayAuctionStateB.currentLeaderUserId,
            winnerUserId: replayAuctionStateB.winnerUserId,
            status: replayAuctionStateB.status,
          },
          blastRadiusAfterPatch: {
            victimCreditsLostToReplay: victimWalletBefore.currentBalanceCredits - victimWalletAfter.currentBalanceCredits - 1,
            attackerCreditsSpent: attackerWalletBefore.currentBalanceCredits - attackerWalletAfter.currentBalanceCredits,
            replayBidsAccepted: 0,
          },
        },
      },
      null,
      2,
    ),
  );

  assertInvariant('accepted' in legitimateVictimBid.body && legitimateVictimBid.body.accepted, 'Victim should still be able to bid from the original client');
  assertInvariant(attackA.status === 401, 'Replay attack A should be rejected with HTTP 401');
  assertInvariant(attackB.status === 401, 'Replay attack B should be rejected with HTTP 401');
  assertInvariant('error' in attackA.body && attackA.body.error === 'UNAUTHORIZED', 'Replay attack A should fail with UNAUTHORIZED');
  assertInvariant('error' in attackB.body && attackB.body.error === 'UNAUTHORIZED', 'Replay attack B should fail with UNAUTHORIZED');
  assertInvariant(victimWalletBefore.currentBalanceCredits - victimWalletAfter.currentBalanceCredits === 1, 'Victim should only pay for the legitimate bid');
  assertInvariant(attackerWalletBefore.currentBalanceCredits === attackerWalletAfter.currentBalanceCredits, 'Attacker should not pay anything');
  assertInvariant(victimLegitLedgerAfter.length === victimLegitLedgerBefore.length + 1, 'Victim ledger should record the legitimate debit');
  assertInvariant(victimReplayLedgerAfterA.length === victimReplayLedgerBeforeA.length, 'Victim replay ledger A should remain unchanged');
  assertInvariant(victimReplayLedgerAfterB.length === victimReplayLedgerBeforeB.length, 'Victim replay ledger B should remain unchanged');
  assertInvariant(attackerReplayLedgerAfterA.length === attackerReplayLedgerBeforeA.length, 'Attacker ledger A should remain unchanged');
  assertInvariant(attackerReplayLedgerAfterB.length === attackerReplayLedgerBeforeB.length, 'Attacker ledger B should remain unchanged');
  assertInvariant(legitimateAuctionState.currentLeaderUserId === victim.id, 'Legitimate auction leader should be the victim');
  assertInvariant(replayAuctionStateA.currentLeaderUserId === null, 'Replay auction A should not gain a leader from the stolen cookie');
  assertInvariant(replayAuctionStateB.currentLeaderUserId === null, 'Replay auction B should not gain a leader from the stolen cookie');
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

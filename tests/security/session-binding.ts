import { createSessionBindingHash, isSessionAbsoluteLifetimeExpired } from '@/server/security/session-binding';

function assertInvariant(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

function main() {
  console.log('Security unit: session binding and absolute lifetime');

  const victimClientHeaders = new Headers({
    'User-Agent': 'AuctionVictimBrowser/1.0',
    'Accept-Language': 'id-ID,id;q=0.9',
  });

  const attackerClientHeaders = new Headers({
    'User-Agent': 'ReplayAttackerBot/9.9',
    'Accept-Language': 'en-US,en;q=0.9',
  });

  const victimHash = createSessionBindingHash(victimClientHeaders);
  const sameVictimHash = createSessionBindingHash(victimClientHeaders);
  const attackerHash = createSessionBindingHash(attackerClientHeaders);

  const issuedNow = Math.floor(Date.now() / 1000);
  const eightHoursAndOneSecondAgo = issuedNow - (8 * 60 * 60 + 1);

  console.log(
    JSON.stringify(
      {
        victimHash,
        sameVictimHash,
        attackerHash,
        activeSessionExpired: isSessionAbsoluteLifetimeExpired({ sessionIssuedAt: issuedNow }),
        expiredSessionExpired: isSessionAbsoluteLifetimeExpired({ sessionIssuedAt: eightHoursAndOneSecondAgo }),
      },
      null,
      2,
    ),
  );

  assertInvariant(victimHash === sameVictimHash, 'The same client profile should produce a stable session binding hash');
  assertInvariant(victimHash !== attackerHash, 'Different client profiles should produce different session binding hashes');
  assertInvariant(isSessionAbsoluteLifetimeExpired({ sessionIssuedAt: issuedNow }) === false, 'Fresh sessions must not expire immediately');
  assertInvariant(isSessionAbsoluteLifetimeExpired({ sessionIssuedAt: eightHoursAndOneSecondAgo }) === true, 'Sessions older than the configured absolute lifetime must expire');
}

main();

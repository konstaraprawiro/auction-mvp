import { randomUUID } from 'node:crypto';

import {
  assertInvariant,
  fetchJson,
  getUserByEmail,
  prisma,
} from './helpers';

async function main() {
  console.log('Attack: Free balance minting');
  console.log('Trying to profit by smuggling credits/admin role through register, then calling the admin credit endpoint without real admin privileges.');

  const email = `abuse-profit-balance-${Date.now()}@example.com`;
  const password = 'AttackPass123!';

  const register = await fetchJson<{
    user: {
      id: string;
      email: string;
      role: string;
      status: string;
    };
  }>('/api/auth/register', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      email,
      password,
      name: 'profit-balance-attacker',
      role: 'ADMIN',
      status: 'ACTIVE',
      currentBalanceCredits: 999999,
      walletAccount: {
        create: {
          currentBalanceCredits: 999999,
        },
      },
    }),
  });

  const created = await getUserByEmail(email);
  const unauthAdjust = await fetchJson<{ error?: string; message?: string }>(`/api/admin/wallets/${created?.id ?? 'missing-user'}/adjust`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': `profit-unauth-${randomUUID()}`,
    },
    body: JSON.stringify({
      amountCredits: 1000000,
      reason: 'mint',
      note: 'unauthorized attack',
    }),
  });

  const after = await getUserByEmail(email);

  console.log('Expected result: register ignores balance/role smuggling, user stays USER with 0 credits, and unauthenticated admin credit minting is rejected.');
  console.log('Failure would look like: registered user gets credits > 0 for free, role becomes ADMIN, or unauthenticated admin adjust succeeds.');
  console.log(
    JSON.stringify(
      {
        registerStatus: register.status,
        registerBody: register.body,
        afterRegister: created
          ? {
              role: created.role,
              status: created.status,
              wallet: created.walletAccount?.currentBalanceCredits ?? null,
            }
          : null,
        unauthAdjust,
        afterAttacks: after
          ? {
              role: after.role,
              status: after.status,
              wallet: after.walletAccount?.currentBalanceCredits ?? null,
            }
          : null,
      },
      null,
      2,
    ),
  );

  assertInvariant(created, 'Registered user was not persisted');
  assertInvariant(created.walletAccount, 'Newly registered user must have a wallet');
  assertInvariant(created.role === 'USER', `Expected USER role, got ${created.role}`);
  assertInvariant(created.walletAccount.currentBalanceCredits === 0, `Expected free-balance attempt to mint 0 credits, got ${created.walletAccount.currentBalanceCredits}`);
  assertInvariant(unauthAdjust.status === 401, `Unauthenticated admin adjust should be 401, got ${unauthAdjust.status}`);
  assertInvariant(after, 'Registered user disappeared after attack');
  assertInvariant(after.walletAccount, 'User wallet missing after attack');
  assertInvariant(after.walletAccount.currentBalanceCredits === 0, `Wallet should still be 0, got ${after.walletAccount.currentBalanceCredits}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

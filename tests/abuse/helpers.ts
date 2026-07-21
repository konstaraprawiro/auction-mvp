import { randomUUID } from 'node:crypto';

import { hash } from 'argon2';
import { PrismaClient } from '@prisma/client';

export const prisma = new PrismaClient();

let resolvedBaseUrl: string | null = process.env.BASE_URL ?? null;

export type SessionCookieJar = {
  values: Map<string, string>;
  baseUrl?: string;
};

export type ClientHeaders = Record<string, string>;

export type FixtureUser = {
  id: string;
  email: string;
  password: string;
};

export function createCookieJar(): SessionCookieJar {
  return { values: new Map() };
}

function candidateBaseUrls(preferred?: string) {
  const discovered = process.env.BASE_URL
    ? [process.env.BASE_URL]
    : [3000, 3001, 3002, 3003, 3004].map((port) => `http://localhost:${port}`);

  return [preferred, ...discovered].filter((value, index, array): value is string => Boolean(value) && array.indexOf(value) === index);
}

function getSetCookies(headers: Headers) {
  const candidate = headers as Headers & { getSetCookie?: () => string[] };

  if (typeof candidate.getSetCookie === 'function') {
    return candidate.getSetCookie();
  }

  const single = headers.get('set-cookie');
  return single ? [single] : [];
}

export function cookieHeader(jar: SessionCookieJar) {
  return Array.from(jar.values.entries())
    .map(([key, value]) => `${key}=${value}`)
    .join('; ');
}

export async function detectBaseUrl(preferred?: string) {
  if (resolvedBaseUrl && !preferred) {
    return resolvedBaseUrl;
  }

  for (const candidate of candidateBaseUrls(preferred ?? resolvedBaseUrl ?? undefined)) {
    try {
      const response = await fetch(`${candidate}/api/auth/csrf`, { redirect: 'manual' });
      const contentType = response.headers.get('content-type') ?? '';

      if (response.ok && contentType.includes('application/json')) {
        resolvedBaseUrl = candidate;
        return resolvedBaseUrl;
      }
    } catch {
      // Try next candidate.
    }
  }

  throw new Error('Could not auto-detect a healthy BASE_URL. Set BASE_URL explicitly, for example http://localhost:3002');
}

export async function fetchJson<T>(
  input: string,
  init: RequestInit = {},
  jar?: SessionCookieJar,
): Promise<{ status: number; body: T; headers: Headers }> {
  const absolute = input.startsWith('http://') || input.startsWith('https://');
  const baseCandidates = absolute
    ? [new URL(input).origin]
    : candidateBaseUrls(jar?.baseUrl ?? resolvedBaseUrl ?? undefined);

  let lastError: Error | null = null;

  for (const baseUrl of baseCandidates) {
    const url = absolute ? input : `${baseUrl}${input}`;
    const headers = new Headers(init.headers ?? {});

    if (jar && jar.values.size > 0) {
      headers.set('cookie', cookieHeader(jar));
    }

    try {
      const response = await fetch(url, {
        ...init,
        headers,
        redirect: 'manual',
      });

      if (jar) {
        for (const setCookie of getSetCookies(response.headers)) {
          const pair = setCookie.split(';', 1)[0] ?? '';
          const separator = pair.indexOf('=');

          if (separator > 0) {
            jar.values.set(pair.slice(0, separator), pair.slice(separator + 1));
          }
        }
      }

      const text = await response.text();
      let body: T;

      try {
        body = text ? (JSON.parse(text) as T) : (null as T);
      } catch {
        throw new Error(`Expected JSON from ${url}, got status=${response.status} body=${text.slice(0, 200)}`);
      }

      if (!absolute && response.status >= 500) {
        throw new Error(`Server ${baseUrl} returned status=${response.status} for ${input}`);
      }

      if (!absolute) {
        resolvedBaseUrl = baseUrl;
        if (jar) {
          jar.baseUrl = baseUrl;
        }
      }

      return {
        status: response.status,
        body,
        headers: response.headers,
      };
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
    }
  }

  throw lastError ?? new Error(`Request failed for ${input}`);
}

export async function loginViaAuthJs(email: string, password: string, clientHeaders?: ClientHeaders) {
  for (const baseUrl of candidateBaseUrls()) {
    const jar = createCookieJar();
    jar.baseUrl = baseUrl;

    try {
      const csrf = await fetchJson<{ csrfToken: string }>('/api/auth/csrf', {
        headers: clientHeaders,
      }, jar);

      const form = new URLSearchParams();
      form.set('email', email);
      form.set('password', password);
      form.set('csrfToken', csrf.body.csrfToken);
      form.set('callbackUrl', `${baseUrl}/auctions`);
      form.set('json', 'true');

      const login = await fetchJson<unknown>(
        '/api/auth/callback/credentials?json=true',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            ...(clientHeaders ?? {}),
          },
          body: form.toString(),
        },
        jar,
      );

      const sessionToken = jar.values.get('authjs.session-token') ?? jar.values.get('__Secure-authjs.session-token');

      if (sessionToken) {
        resolvedBaseUrl = baseUrl;

        return {
          jar,
          callbackStatus: login.status,
          sessionEmail: email,
          baseUrl,
        };
      }
    } catch {
      // Try next candidate.
    }
  }

  throw new Error(`Login failed for ${email} on every candidate BASE_URL`);
}

export async function getSeedAdminId() {
  const admin = await prisma.user.findUnique({
    where: { email: 'admin@example.com' },
    select: { id: true },
  });

  if (!admin) {
    throw new Error('Seed admin user not found. Run npm run db:seed first.');
  }

  return admin.id;
}

export async function createFixtureUser(input: {
  label: string;
  credits: number;
  password?: string;
}) {
  const password = input.password ?? 'AttackPass123!';
  const passwordHash = await hash(password);
  const email = `${input.label}-${Date.now()}-${Math.random().toString(16).slice(2)}@example.com`;

  const user = await prisma.user.create({
    data: {
      email,
      name: input.label,
      emailVerified: new Date(),
      passwordHash,
      role: 'USER',
      status: 'ACTIVE',
      walletAccount: {
        create: {
          currentBalanceCredits: input.credits,
        },
      },
    },
    select: {
      id: true,
      email: true,
    },
  });

  return {
    ...user,
    password,
  } satisfies FixtureUser;
}

export async function createLiveAuction(input: {
  label: string;
  createdByUserId: string;
  endsInSeconds?: number;
  currentLeaderUserId?: string | null;
  totalBids?: number;
  currentPriceCents?: number;
}) {
  const now = new Date();
  const startedAt = new Date(now.getTime() - 60_000);
  const endsAt = new Date(now.getTime() + (input.endsInSeconds ?? 300) * 1000);

  return prisma.auction.create({
    data: {
      slug: `${input.label}-${randomUUID()}`,
      title: input.label,
      description: `Abuse test fixture ${input.label}`,
      retailPriceCents: 250000,
      startPriceCents: 1000,
      currentPriceCents: input.currentPriceCents ?? 1000,
      bidCostCredits: 1,
      priceIncrementCents: 1000,
      extensionWindowSeconds: 10,
      extensionSeconds: 10,
      status: 'LIVE',
      scheduledStartAt: startedAt,
      startedAt,
      endsAt,
      currentLeaderUserId: input.currentLeaderUserId ?? null,
      totalBids: input.totalBids ?? 0,
      createdByUserId: input.createdByUserId,
    },
    select: {
      id: true,
      slug: true,
      endsAt: true,
    },
  });
}

export async function getWalletByUserId(userId: string) {
  const wallet = await prisma.walletAccount.findUnique({
    where: { userId },
    select: {
      id: true,
      userId: true,
      currentBalanceCredits: true,
      version: true,
      updatedAt: true,
    },
  });

  if (!wallet) {
    throw new Error(`Wallet not found for user ${userId}`);
  }

  return wallet;
}

export async function getAuctionStateBySlug(slug: string) {
  const auction = await prisma.auction.findUnique({
    where: { slug },
    select: {
      id: true,
      slug: true,
      status: true,
      currentPriceCents: true,
      totalBids: true,
      currentLeaderUserId: true,
      winnerUserId: true,
      endsAt: true,
      finalizedAt: true,
    },
  });

  if (!auction) {
    throw new Error(`Auction not found for slug ${slug}`);
  }

  return auction;
}

export async function getUserByEmail(email: string) {
  return prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      email: true,
      role: true,
      status: true,
      walletAccount: {
        select: {
          id: true,
          currentBalanceCredits: true,
          version: true,
        },
      },
    },
  });
}

export async function getWalletLedgerEntries(input: {
  userId?: string;
  auctionId?: string;
}) {
  return prisma.walletLedger.findMany({
    where: {
      ...(input.userId ? { userId: input.userId } : {}),
      ...(input.auctionId ? { auctionId: input.auctionId } : {}),
    },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      userId: true,
      auctionId: true,
      entryType: true,
      reasonCode: true,
      amountCredits: true,
      balanceBeforeCredits: true,
      balanceAfterCredits: true,
      createdByUserId: true,
      createdAt: true,
    },
  });
}

export async function placeBid(slug: string, jar: SessionCookieJar, idempotencyKey: string = randomUUID(), clientHeaders?: ClientHeaders) {
  const response = await fetchJson<
    | {
        accepted: true;
        outcomeCode: 'ACCEPTED';
        message: string;
        currentPriceCents: number;
        totalBids: number;
        walletBalanceCredits: number;
        endsAt: string;
        serverNow: string;
      }
    | {
        accepted: false;
        reasonCode: string;
        outcomeCode: string;
        message: string;
        serverNow: string;
      }
  >(
    `/api/auctions/${slug}/bid`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
        ...(clientHeaders ?? {}),
      },
      body: JSON.stringify({}),
    },
    jar,
  );

  return {
    idempotencyKey,
    status: response.status,
    body: response.body,
  };
}

export function outcomeLabel(result: { body: { accepted: boolean; outcomeCode?: string; reasonCode?: string } }) {
  if (result.body.accepted) {
    return 'ACCEPTED';
  }

  return result.body.reasonCode ?? result.body.outcomeCode ?? 'UNKNOWN';
}

export function countByOutcome(results: Array<{ body: { accepted: boolean; outcomeCode?: string; reasonCode?: string } }>) {
  return results.reduce<Record<string, number>>((accumulator, result) => {
    const key = outcomeLabel(result);
    accumulator[key] = (accumulator[key] ?? 0) + 1;
    return accumulator;
  }, {});
}

export async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export function assertInvariant(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

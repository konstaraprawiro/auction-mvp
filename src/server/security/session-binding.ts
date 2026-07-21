import { createHash, timingSafeEqual } from 'node:crypto';

import type { JWT } from 'next-auth/jwt';
import { getToken } from 'next-auth/jwt';

import { env } from '@/lib/env';

type HeaderStore = Pick<Headers, 'get'>;

const SESSION_BINDING_HEADER_NAMES = ['user-agent', 'accept-language'] as const;

function normalizeBindingComponent(value: string | null) {
  return (value ?? 'missing')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function safeEqual(left: string, right: string) {
  const leftBuffer = Buffer.from(left, 'utf8');
  const rightBuffer = Buffer.from(right, 'utf8');

  if (leftBuffer.length !== rightBuffer.length) {
    return false;
  }

  return timingSafeEqual(leftBuffer, rightBuffer);
}

export function createSessionBindingHash(headers: HeaderStore) {
  const payload = SESSION_BINDING_HEADER_NAMES
    .map((headerName) => `${headerName}:${normalizeBindingComponent(headers.get(headerName))}`)
    .join('|');

  return createHash('sha256')
    .update(payload)
    .digest('base64url');
}

export function isSessionAbsoluteLifetimeExpired(token: Pick<JWT, 'sessionIssuedAt'>, nowMs = Date.now()) {
  if (typeof token.sessionIssuedAt !== 'number') {
    return true;
  }

  return nowMs >= (token.sessionIssuedAt + env.AUTH_SESSION_ABSOLUTE_MAX_AGE_SECONDS) * 1000;
}

export async function verifyBoundSession(request: Request) {
  const token = await getToken({
    req: request,
    secret: env.AUTH_SECRET,
    secureCookie: env.AUTH_URL.startsWith('https://'),
  });

  if (!token) {
    return {
      valid: false as const,
      reason: 'MISSING_TOKEN' as const,
    };
  }

  if (isSessionAbsoluteLifetimeExpired(token)) {
    return {
      valid: false as const,
      reason: 'SESSION_EXPIRED' as const,
      token,
    };
  }

  if (typeof token.sessionBindingHash !== 'string') {
    return {
      valid: false as const,
      reason: 'MISSING_BINDING' as const,
      token,
    };
  }

  const currentBindingHash = createSessionBindingHash(request.headers);

  if (!safeEqual(token.sessionBindingHash, currentBindingHash)) {
    return {
      valid: false as const,
      reason: 'BINDING_MISMATCH' as const,
      token,
    };
  }

  return {
    valid: true as const,
    token,
  };
}

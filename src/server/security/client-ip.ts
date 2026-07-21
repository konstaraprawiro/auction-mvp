import { isIP } from 'node:net';

import { env } from '@/lib/env';

type HeaderStore = Pick<Headers, 'get'>;

type ClientIpSource = 'peer' | 'x-forwarded-for' | 'x-real-ip' | 'unknown';

export type ClientIpResolution = {
  ipAddress: string;
  source: ClientIpSource;
};

function normalizeIpCandidate(raw: string | null | undefined) {
  if (!raw) {
    return null;
  }

  let candidate = raw.trim();

  if (!candidate) {
    return null;
  }

  const ipv6WithPortMatch = candidate.match(/^\[([^\]]+)\]:(\d+)$/);

  if (ipv6WithPortMatch) {
    candidate = ipv6WithPortMatch[1] ?? candidate;
  }

  const lastColon = candidate.lastIndexOf(':');
  const firstColon = candidate.indexOf(':');

  if (lastColon > 0 && firstColon === lastColon) {
    const maybeIpv4 = candidate.slice(0, lastColon);
    const maybePort = candidate.slice(lastColon + 1);

    if (isIP(maybeIpv4) === 4 && /^\d+$/.test(maybePort)) {
      candidate = maybeIpv4;
    }
  }

  if (candidate.startsWith('::ffff:')) {
    const mappedIpv4 = candidate.slice('::ffff:'.length);

    if (isIP(mappedIpv4) === 4) {
      candidate = mappedIpv4;
    }
  }

  const zoneSeparator = candidate.indexOf('%');

  if (zoneSeparator >= 0) {
    candidate = candidate.slice(0, zoneSeparator);
  }

  return isIP(candidate) ? candidate : null;
}

function readSingleIpHeader(headers: HeaderStore, headerName: 'x-forwarded-for' | 'x-real-ip') {
  const raw = headers.get(headerName)?.trim();

  if (!raw || raw.includes(',')) {
    return null;
  }

  return normalizeIpCandidate(raw);
}

export function resolveClientIp(input: {
  headers: HeaderStore;
  peerIp?: string | null;
  trustProxyHeaders?: boolean;
  allowRealIpFallback?: boolean;
}): ClientIpResolution {
  const trustProxyHeaders = input.trustProxyHeaders ?? env.TRUST_PROXY_HEADERS;
  const allowRealIpFallback = input.allowRealIpFallback ?? env.TRUST_PROXY_REAL_IP_FALLBACK;

  if (trustProxyHeaders) {
    const forwardedFor = readSingleIpHeader(input.headers, 'x-forwarded-for');

    if (forwardedFor) {
      return {
        ipAddress: forwardedFor,
        source: 'x-forwarded-for',
      };
    }

    if (allowRealIpFallback) {
      const realIp = readSingleIpHeader(input.headers, 'x-real-ip');

      if (realIp) {
        return {
          ipAddress: realIp,
          source: 'x-real-ip',
        };
      }
    }
  }

  const peerIp = normalizeIpCandidate(input.peerIp);

  if (peerIp) {
    return {
      ipAddress: peerIp,
      source: 'peer',
    };
  }

  return {
    ipAddress: 'unknown',
    source: 'unknown',
  };
}

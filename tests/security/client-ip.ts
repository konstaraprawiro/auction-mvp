import { resolveClientIp } from '@/server/security/client-ip';

function assertInvariant(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

function main() {
  console.log('Security unit: client IP derivation and proxy-header trust');

  const directSpoofed = resolveClientIp({
    headers: new Headers({
      'X-Forwarded-For': '198.51.100.77',
      'X-Real-IP': '198.51.100.88',
    }),
    trustProxyHeaders: false,
  });

  const trustedSingleProxy = resolveClientIp({
    headers: new Headers({
      'X-Forwarded-For': '198.51.100.77',
    }),
    trustProxyHeaders: true,
  });

  const trustedAppendChain = resolveClientIp({
    headers: new Headers({
      'X-Forwarded-For': '198.51.100.77, 10.0.0.2',
    }),
    trustProxyHeaders: true,
  });

  const trustedRealIpFallback = resolveClientIp({
    headers: new Headers({
      'X-Real-IP': '198.51.100.99',
    }),
    trustProxyHeaders: true,
    allowRealIpFallback: true,
  });

  const socketPeerFallback = resolveClientIp({
    headers: new Headers(),
    peerIp: '::ffff:127.0.0.1',
    trustProxyHeaders: false,
  });

  console.log(
    JSON.stringify(
      {
        directSpoofed,
        trustedSingleProxy,
        trustedAppendChain,
        trustedRealIpFallback,
        socketPeerFallback,
      },
      null,
      2,
    ),
  );

  assertInvariant(directSpoofed.ipAddress === 'unknown', 'Direct client-supplied proxy headers must be ignored by default');
  assertInvariant(trustedSingleProxy.ipAddress === '198.51.100.77', 'Trusted single-hop proxy headers should still resolve the client IP');
  assertInvariant(trustedAppendChain.ipAddress === 'unknown', 'Append-style X-Forwarded-For chains should be rejected by this minimal hardening');
  assertInvariant(trustedRealIpFallback.ipAddress === '198.51.100.99', 'Trusted X-Real-IP fallback should work only when explicitly enabled');
  assertInvariant(socketPeerFallback.ipAddress === '127.0.0.1', 'Socket peer fallback should normalize IPv4-mapped IPv6 addresses');
}

main();

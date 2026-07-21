type Bucket = {
  count: number;
  resetAt: number;
};

const buckets = new Map<string, Bucket>();

function nowMs() {
  return Date.now();
}

function cleanupExpired() {
  const now = nowMs();

  for (const [key, bucket] of buckets.entries()) {
    if (bucket.resetAt <= now) {
      buckets.delete(key);
    }
  }
}

export function checkRateLimit(input: {
  namespace: string;
  key: string;
  limit: number;
  windowSeconds: number;
}) {
  cleanupExpired();

  const compositeKey = `${input.namespace}:${input.key}`;
  const now = nowMs();
  const windowMs = input.windowSeconds * 1000;
  const existing = buckets.get(compositeKey);

  if (!existing || existing.resetAt <= now) {
    const fresh = {
      count: 1,
      resetAt: now + windowMs,
    };

    buckets.set(compositeKey, fresh);

    return {
      allowed: true,
      remaining: Math.max(input.limit - 1, 0),
      retryAfterSeconds: 0,
    };
  }

  if (existing.count >= input.limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(Math.ceil((existing.resetAt - now) / 1000), 1),
    };
  }

  existing.count += 1;
  buckets.set(compositeKey, existing);

  return {
    allowed: true,
    remaining: Math.max(input.limit - existing.count, 0),
    retryAfterSeconds: 0,
  };
}

export function resetRateLimitStore() {
  buckets.clear();
}

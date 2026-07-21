import { z } from 'zod';

import { booleanEnvFlag } from '@/lib/env-coercion';

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  AUTH_SECRET: z.string().min(32),
  AUTH_URL: z.string().url(),
  AUTH_SESSION_ABSOLUTE_MAX_AGE_SECONDS: z.coerce.number().int().positive().default(28800),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  SENTRY_DSN: z.string().default(''),
  CRON_SHARED_SECRET: z.string().min(16),
  TRUST_PROXY_HEADERS: booleanEnvFlag.default(false),
  TRUST_PROXY_REAL_IP_FALLBACK: booleanEnvFlag.default(false),
  FINALIZER_BATCH_SIZE: z.coerce.number().int().positive().default(50),
  LOGIN_RATE_LIMIT_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  LOGIN_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().positive().default(900),
  BID_RATE_LIMIT_USER_MAX_REQUESTS: z.coerce.number().int().positive().default(10),
  BID_RATE_LIMIT_USER_WINDOW_SECONDS: z.coerce.number().int().positive().default(10),
  BID_RATE_LIMIT_IP_MAX_REQUESTS: z.coerce.number().int().positive().default(30),
  BID_RATE_LIMIT_IP_WINDOW_SECONDS: z.coerce.number().int().positive().default(10),
  AUCTION_BID_COST_CREDITS: z.coerce.number().int().positive().default(1),
  AUCTION_PRICE_INCREMENT_CENTS: z.coerce.number().int().positive().default(1000),
  AUCTION_EXTENSION_WINDOW_SECONDS: z.coerce.number().int().positive().default(10),
  AUCTION_EXTENSION_SECONDS: z.coerce.number().int().positive().default(10),
});

export const env = envSchema.parse({
  DATABASE_URL: process.env.DATABASE_URL,
  AUTH_SECRET: process.env.AUTH_SECRET,
  AUTH_URL: process.env.AUTH_URL,
  AUTH_SESSION_ABSOLUTE_MAX_AGE_SECONDS: process.env.AUTH_SESSION_ABSOLUTE_MAX_AGE_SECONDS,
  LOG_LEVEL: process.env.LOG_LEVEL,
  SENTRY_DSN: process.env.SENTRY_DSN,
  CRON_SHARED_SECRET: process.env.CRON_SHARED_SECRET,
  TRUST_PROXY_HEADERS: process.env.TRUST_PROXY_HEADERS,
  TRUST_PROXY_REAL_IP_FALLBACK: process.env.TRUST_PROXY_REAL_IP_FALLBACK,
  FINALIZER_BATCH_SIZE: process.env.FINALIZER_BATCH_SIZE,
  LOGIN_RATE_LIMIT_MAX_ATTEMPTS: process.env.LOGIN_RATE_LIMIT_MAX_ATTEMPTS,
  LOGIN_RATE_LIMIT_WINDOW_SECONDS: process.env.LOGIN_RATE_LIMIT_WINDOW_SECONDS,
  BID_RATE_LIMIT_USER_MAX_REQUESTS: process.env.BID_RATE_LIMIT_USER_MAX_REQUESTS,
  BID_RATE_LIMIT_USER_WINDOW_SECONDS: process.env.BID_RATE_LIMIT_USER_WINDOW_SECONDS,
  BID_RATE_LIMIT_IP_MAX_REQUESTS: process.env.BID_RATE_LIMIT_IP_MAX_REQUESTS,
  BID_RATE_LIMIT_IP_WINDOW_SECONDS: process.env.BID_RATE_LIMIT_IP_WINDOW_SECONDS,
  AUCTION_BID_COST_CREDITS: process.env.AUCTION_BID_COST_CREDITS,
  AUCTION_PRICE_INCREMENT_CENTS: process.env.AUCTION_PRICE_INCREMENT_CENTS,
  AUCTION_EXTENSION_WINDOW_SECONDS: process.env.AUCTION_EXTENSION_WINDOW_SECONDS,
  AUCTION_EXTENSION_SECONDS: process.env.AUCTION_EXTENSION_SECONDS,
});

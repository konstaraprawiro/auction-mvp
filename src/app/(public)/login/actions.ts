'use server';

import { headers } from 'next/headers';
import { AuthError } from 'next-auth';

import { signIn } from '@/auth';
import { env } from '@/lib/env';
import { resolveClientIp } from '@/server/security/client-ip';
import { checkRateLimit } from '@/server/security/rate-limit';
import { loginSchema } from '@/server/validation/auth';

export type LoginActionState = {
  error?: string;
};

export async function loginAction(_prevState: LoginActionState, formData: FormData): Promise<LoginActionState> {
  const parsed = loginSchema.safeParse({
    email: formData.get('email'),
    password: formData.get('password'),
  });

  if (!parsed.success) {
    return { error: 'Email atau password tidak valid.' };
  }

  const headerStore = await headers();
  const ipAddress = resolveClientIp({ headers: headerStore }).ipAddress;
  const loginRateLimit = checkRateLimit({
    namespace: 'login',
    key: `${ipAddress}:${parsed.data.email.toLowerCase()}`,
    limit: env.LOGIN_RATE_LIMIT_MAX_ATTEMPTS,
    windowSeconds: env.LOGIN_RATE_LIMIT_WINDOW_SECONDS,
  });

  if (!loginRateLimit.allowed) {
    return {
      error: `Terlalu banyak percobaan login. Coba lagi dalam ${loginRateLimit.retryAfterSeconds} detik.`,
    };
  }

  try {
    await signIn('credentials', {
      email: parsed.data.email,
      password: parsed.data.password,
      redirectTo: '/auctions',
    });

    return {};
  } catch (error) {
    if (error instanceof AuthError) {
      return { error: 'Login gagal. Cek email dan password.' };
    }

    throw error;
  }
}

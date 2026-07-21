import Credentials from 'next-auth/providers/credentials';
import type { NextAuthConfig } from 'next-auth';

import { env } from '@/lib/env';
import { verifyUserCredentials } from '@/server/auth/service';
import { createSessionBindingHash, isSessionAbsoluteLifetimeExpired } from '@/server/security/session-binding';

export const authConfig: NextAuthConfig = {
  secret: env.AUTH_SECRET,
  trustHost: true,
  session: {
    strategy: 'jwt',
    maxAge: env.AUTH_SESSION_ABSOLUTE_MAX_AGE_SECONDS,
  },
  pages: {
    signIn: '/login',
  },
  providers: [
    Credentials({
      name: 'credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials, request) {
        const email = typeof credentials?.email === 'string' ? credentials.email : '';
        const password = typeof credentials?.password === 'string' ? credentials.password : '';
        const user = await verifyUserCredentials({ email, password });

        if (!user) {
          return null;
        }

        return {
          ...user,
          sessionBindingHash: createSessionBindingHash(request.headers),
          sessionIssuedAt: Math.floor(Date.now() / 1000),
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = user.role;
        token.status = user.status;
        token.sessionBindingHash = user.sessionBindingHash;
        token.sessionIssuedAt = user.sessionIssuedAt;
      }

      if (isSessionAbsoluteLifetimeExpired(token)) {
        return null;
      }

      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = typeof token.id === 'string' ? token.id : '';
        session.user.role = token.role;
        session.user.status = token.status;
      }

      return session;
    },
  },
};

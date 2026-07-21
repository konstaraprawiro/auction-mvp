import type { UserRole, UserStatus } from '@prisma/client';
import 'next-auth';
import 'next-auth/jwt';

declare module 'next-auth' {
  interface Session {
    user?: {
      id: string;
      email?: string | null;
      role: UserRole;
      status: UserStatus;
      name?: string | null;
      image?: string | null;
    };
  }

  interface User {
    id: string;
    role: UserRole;
    status: UserStatus;
    sessionBindingHash?: string;
    sessionIssuedAt?: number;
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    id: string;
    role: UserRole;
    status: UserStatus;
    sessionBindingHash?: string;
    sessionIssuedAt?: number;
  }
}

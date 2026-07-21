import { redirect } from 'next/navigation';

import { auth } from '@/auth';
import { verifyBoundSession } from '@/server/security/session-binding';
import { ForbiddenAppError, UnauthorizedAppError } from '@/server/shared/errors';

export async function requireSessionUser() {
  const session = await auth();

  if (!session?.user?.id) {
    throw new UnauthorizedAppError('Authentication required');
  }

  return session.user;
}

export async function requireAdminUser() {
  const user = await requireSessionUser();

  if (user.role !== 'ADMIN') {
    throw new ForbiddenAppError('Admin access required');
  }

  return user;
}

export async function requireBoundSessionUser(request: Request) {
  const user = await requireSessionUser();
  const verification = await verifyBoundSession(request);

  if (!verification.valid || verification.token.id !== user.id) {
    throw new UnauthorizedAppError('Session verification failed, please sign in again');
  }

  return user;
}

export async function requireBoundAdminUser(request: Request) {
  const user = await requireBoundSessionUser(request);

  if (user.role !== 'ADMIN') {
    throw new ForbiddenAppError('Admin access required');
  }

  return user;
}

export async function requireSessionPageUser() {
  const session = await auth();

  if (!session?.user?.id) {
    redirect('/login');
  }

  return session.user;
}

export async function requireAdminPageUser() {
  const user = await requireSessionPageUser();

  if (user.role !== 'ADMIN') {
    redirect('/');
  }

  return user;
}

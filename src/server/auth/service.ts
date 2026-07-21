import { hash, verify } from 'argon2';
import { Prisma } from '@prisma/client';

import { prisma } from '@/lib/prisma';
import { ValidationAppError } from '@/server/shared/errors';

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

export async function verifyUserCredentials(input: { email: string; password: string }) {
  const email = normalizeEmail(input.email);

  if (!email || !input.password) {
    return null;
  }

  const user = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      email: true,
      name: true,
      image: true,
      passwordHash: true,
      role: true,
      status: true,
    },
  });

  if (!user) {
    return null;
  }

  const matches = await verify(user.passwordHash, input.password);

  if (!matches || user.status !== 'ACTIVE') {
    return null;
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });

  return {
    id: user.id,
    email: user.email,
    name: user.name,
    image: user.image,
    role: user.role,
    status: user.status,
  };
}

export async function registerUser(input: { email: string; password: string; name?: string }) {
  const email = normalizeEmail(input.email);
  const password = input.password;
  const name = input.name?.trim() || null;

  if (!email) {
    throw new ValidationAppError('Email is required');
  }

  if (password.length < 12) {
    throw new ValidationAppError('Password must be at least 12 characters');
  }

  const passwordHash = await hash(password);

  try {
    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          name,
          emailVerified: new Date(),
          passwordHash,
          role: 'USER',
          status: 'ACTIVE',
        },
        select: {
          id: true,
          email: true,
          role: true,
          status: true,
          createdAt: true,
        },
      });

      await tx.walletAccount.create({
        data: {
          userId: user.id,
          currentBalanceCredits: 0,
        },
      });

      return user;
    });

    return result;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ValidationAppError('Email already registered');
    }

    throw error;
  }
}

import { NextResponse } from 'next/server';
import { ZodError } from 'zod';

import { AppError } from '@/server/shared/errors';

export function jsonOk<T>(data: T, init?: ResponseInit) {
  return NextResponse.json(data, init);
}

export function jsonError(error: unknown) {
  if (error instanceof ZodError) {
    return NextResponse.json(
      {
        error: 'VALIDATION_ERROR',
        details: error.flatten(),
      },
      { status: 400 },
    );
  }

  if (error instanceof AppError) {
    return NextResponse.json(
      {
        error: error.code,
        message: error.message,
      },
      { status: error.statusCode },
    );
  }

  return NextResponse.json(
    {
      error: 'INTERNAL_SERVER_ERROR',
      message: 'Unexpected server error',
    },
    { status: 500 },
  );
}

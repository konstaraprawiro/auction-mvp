import { randomUUID } from 'node:crypto';

import { Prisma, type IdempotencyStatus } from '@prisma/client';

import { prisma } from '@/lib/prisma';
import { writeAdminAuditLog } from '@/server/audit/service';
import { AppError, ConflictAppError, ForbiddenAppError, NotFoundAppError } from '@/server/shared/errors';

type AdjustCreditsInput = {
  actorUserId: string;
  userId: string;
  amountCredits: number;
  reason: string;
  note?: string;
  idempotencyKey: string;
};

type AdjustCreditsResult = {
  walletId: string;
  userId: string;
  ledgerEntryId: string;
  entryType: 'CREDIT' | 'DEBIT';
  reasonCode: 'ADMIN_GRANT' | 'ADMIN_DEDUCT';
  amountCredits: number;
  balanceBeforeCredits: number;
  balanceAfterCredits: number;
  createdAt: string;
};

type StoredAdjustmentReplay =
  | { ok: true; result: AdjustCreditsResult }
  | { ok: false; error: { statusCode: number; code: string; message: string } };

type LockedWalletIdempotencyRow = {
  id: string;
  request_hash: string;
  status: IdempotencyStatus;
  response_body: Prisma.JsonValue | null;
};

function buildLedgerNote(reason: string, note?: string) {
  return note?.trim() ? `${reason.trim()}\n\n${note.trim()}` : reason.trim();
}

function isStoredAdjustmentReplay(value: Prisma.JsonValue | null): value is StoredAdjustmentReplay {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }

  return 'ok' in value;
}

function replayAdjustmentFailure(stored: Extract<StoredAdjustmentReplay, { ok: false }>): never {
  throw new AppError(stored.error.statusCode, stored.error.code, stored.error.message);
}

function serializeWalletAudit(input: {
  walletId: string;
  userId: string;
  balanceBeforeCredits: number;
  balanceAfterCredits: number;
  amountCredits: number;
  entryType: 'CREDIT' | 'DEBIT';
  reasonCode: 'ADMIN_GRANT' | 'ADMIN_DEDUCT';
  ledgerEntryId?: string;
  note?: string;
}) {
  return {
    walletId: input.walletId,
    userId: input.userId,
    balanceBeforeCredits: input.balanceBeforeCredits,
    balanceAfterCredits: input.balanceAfterCredits,
    amountCredits: input.amountCredits,
    entryType: input.entryType,
    reasonCode: input.reasonCode,
    ledgerEntryId: input.ledgerEntryId ?? null,
    note: input.note ?? null,
  };
}

async function requireAdminActor(tx: Prisma.TransactionClient, actorUserId: string) {
  const actor = await tx.user.findUnique({
    where: { id: actorUserId },
    select: { id: true, role: true, status: true },
  });

  if (!actor || actor.role !== 'ADMIN' || actor.status !== 'ACTIVE') {
    throw new ForbiddenAppError('Admin access required');
  }

  return actor;
}

async function createOrReplayWalletAdjustmentIdempotency(
  tx: Prisma.TransactionClient,
  input: AdjustCreditsInput,
  requestHash: string,
): Promise<{ id: string; replay: StoredAdjustmentReplay | null }> {
  const actorKey = `admin:${input.actorUserId}:wallet:${input.userId}`;

  const insertedRows = await tx.$queryRaw<Array<{ id: string }>>`
    INSERT INTO idempotency_keys (
      id,
      scope,
      actor_key,
      actor_user_id,
      idempotency_key,
      request_hash,
      status,
      created_at,
      updated_at
    )
    VALUES (
      ${randomUUID()},
      'ADMIN_CREDIT_ADJUSTMENT',
      ${actorKey},
      ${input.actorUserId},
      ${input.idempotencyKey},
      ${requestHash},
      'PROCESSING',
      clock_timestamp(),
      clock_timestamp()
    )
    ON CONFLICT (scope, actor_key, idempotency_key) DO NOTHING
    RETURNING id
  `;

  const inserted = insertedRows[0];

  if (inserted) {
    return { id: inserted.id, replay: null };
  }

  const rows = await tx.$queryRaw<LockedWalletIdempotencyRow[]>`
    SELECT id, request_hash, status, response_body
    FROM idempotency_keys
    WHERE scope = 'ADMIN_CREDIT_ADJUSTMENT'
      AND actor_key = ${actorKey}
      AND idempotency_key = ${input.idempotencyKey}
    FOR UPDATE
  `;

  const existing = rows[0];

  if (!existing) {
    throw new ConflictAppError('Idempotency state changed during request, please retry');
  }

  if (existing.request_hash !== requestHash) {
    throw new ConflictAppError('Same idempotency key used with a different payload');
  }

  if ((existing.status === 'SUCCEEDED' || existing.status === 'FAILED') && isStoredAdjustmentReplay(existing.response_body)) {
    return { id: existing.id, replay: existing.response_body };
  }

  throw new ConflictAppError('Request with this idempotency key is still processing');
}

async function persistWalletAdjustmentReplay(
  tx: Prisma.TransactionClient,
  idempotencyId: string,
  replay: StoredAdjustmentReplay,
  responseCode: number,
  resourceId?: string,
) {
  await tx.idempotencyKey.update({
    where: { id: idempotencyId },
    data: {
      status: replay.ok ? 'SUCCEEDED' : 'FAILED',
      responseCode,
      responseBody: replay as Prisma.InputJsonValue,
      resourceType: replay.ok ? 'wallet_ledger' : 'wallet_adjustment',
      resourceId: resourceId ?? null,
    },
  });
}

export async function getWalletByUserId(userId: string) {
  return prisma.walletAccount.findUnique({
    where: { userId },
    select: {
      id: true,
      userId: true,
      currentBalanceCredits: true,
      version: true,
      updatedAt: true,
    },
  });
}

export async function getWalletLedgerByUserId(userId: string) {
  return prisma.walletLedger.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: {
      id: true,
      entryType: true,
      reasonCode: true,
      amountCredits: true,
      balanceBeforeCredits: true,
      balanceAfterCredits: true,
      referenceType: true,
      referenceId: true,
      auctionId: true,
      note: true,
      createdAt: true,
    },
  });
}

export async function adjustCredits(input: AdjustCreditsInput) {
  const requestHash = JSON.stringify({
    userId: input.userId,
    amountCredits: input.amountCredits,
    reason: input.reason,
    note: input.note?.trim() ?? '',
  });

  return prisma.$transaction(
    async (tx) => {
      await requireAdminActor(tx, input.actorUserId);

      const idem = await createOrReplayWalletAdjustmentIdempotency(tx, input, requestHash);

      if (idem.replay) {
        if (idem.replay.ok) {
          return idem.replay.result;
        }

        replayAdjustmentFailure(idem.replay);
      }

      const targetUser = await tx.user.findUnique({
        where: { id: input.userId },
        select: { id: true },
      });

      if (!targetUser) {
        const replay: StoredAdjustmentReplay = {
          ok: false,
          error: {
            statusCode: 404,
            code: 'NOT_FOUND',
            message: 'Target user not found',
          },
        };
        await persistWalletAdjustmentReplay(tx, idem.id, replay, 404);
        replayAdjustmentFailure(replay);
      }

      const walletRows = await tx.$queryRaw<Array<{ id: string; current_balance_credits: number }>>`
        SELECT id, current_balance_credits
        FROM wallet_accounts
        WHERE user_id = ${input.userId}
        FOR UPDATE
      `;

      const wallet = walletRows[0];

      if (!wallet) {
        const replay: StoredAdjustmentReplay = {
          ok: false,
          error: {
            statusCode: 404,
            code: 'NOT_FOUND',
            message: 'Wallet account not found',
          },
        };
        await persistWalletAdjustmentReplay(tx, idem.id, replay, 404);
        replayAdjustmentFailure(replay);
      }

      const absoluteAmount = Math.abs(input.amountCredits);
      const entryType = input.amountCredits > 0 ? 'CREDIT' : 'DEBIT';
      const reasonCode = input.amountCredits > 0 ? 'ADMIN_GRANT' : 'ADMIN_DEDUCT';
      const balanceBeforeCredits = wallet.current_balance_credits;
      const balanceAfterCredits = entryType === 'CREDIT'
        ? balanceBeforeCredits + absoluteAmount
        : balanceBeforeCredits - absoluteAmount;

      if (balanceAfterCredits < 0) {
        const replay: StoredAdjustmentReplay = {
          ok: false,
          error: {
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Wallet balance cannot go negative',
          },
        };
        await persistWalletAdjustmentReplay(tx, idem.id, replay, 409);
        replayAdjustmentFailure(replay);
      }

      const ledgerEntryId = randomUUID();
      const createdAt = new Date();
      const note = buildLedgerNote(input.reason, input.note);

      await tx.walletLedger.create({
        data: {
          id: ledgerEntryId,
          walletAccountId: wallet.id,
          userId: input.userId,
          entryType,
          reasonCode,
          amountCredits: absoluteAmount,
          balanceBeforeCredits,
          balanceAfterCredits,
          referenceType: 'ADMIN_ADJUSTMENT',
          referenceId: idem.id,
          createdByUserId: input.actorUserId,
          note,
          createdAt,
        },
      });

      await tx.walletAccount.update({
        where: { id: wallet.id },
        data: {
          currentBalanceCredits: balanceAfterCredits,
          version: { increment: 1 },
        },
      });

      await writeAdminAuditLog({
        tx,
        adminUserId: input.actorUserId,
        action: 'CREDIT_ADJUST',
        targetType: 'WALLET',
        targetId: wallet.id,
        reason: input.reason,
        beforeData: serializeWalletAudit({
          walletId: wallet.id,
          userId: input.userId,
          balanceBeforeCredits,
          balanceAfterCredits: balanceBeforeCredits,
          amountCredits: absoluteAmount,
          entryType,
          reasonCode,
        }),
        afterData: serializeWalletAudit({
          walletId: wallet.id,
          userId: input.userId,
          balanceBeforeCredits,
          balanceAfterCredits,
          amountCredits: absoluteAmount,
          entryType,
          reasonCode,
          ledgerEntryId,
          note,
        }),
        idempotencyKeyId: idem.id,
      });

      const result: AdjustCreditsResult = {
        walletId: wallet.id,
        userId: input.userId,
        ledgerEntryId,
        entryType,
        reasonCode,
        amountCredits: absoluteAmount,
        balanceBeforeCredits,
        balanceAfterCredits,
        createdAt: createdAt.toISOString(),
      };

      await persistWalletAdjustmentReplay(tx, idem.id, { ok: true, result }, 200, ledgerEntryId);

      return result;
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    },
  );
}

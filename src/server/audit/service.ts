import { Prisma, type AuditAction, type AuditTargetType } from '@prisma/client';

type WriteAdminAuditLogInput = {
  tx: Prisma.TransactionClient;
  adminUserId: string;
  action: AuditAction;
  targetType: AuditTargetType;
  targetId: string;
  reason?: string | null;
  beforeData?: Prisma.InputJsonValue | null;
  afterData?: Prisma.InputJsonValue | null;
  idempotencyKeyId?: string | null;
};

export async function writeAdminAuditLog(input: WriteAdminAuditLogInput) {
  return input.tx.adminAuditLog.create({
    data: {
      adminUserId: input.adminUserId,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId,
      reason: input.reason ?? null,
      ...(input.beforeData !== undefined && input.beforeData !== null ? { beforeData: input.beforeData } : {}),
      ...(input.afterData !== undefined && input.afterData !== null ? { afterData: input.afterData } : {}),
      idempotencyKeyId: input.idempotencyKeyId ?? null,
    },
  });
}

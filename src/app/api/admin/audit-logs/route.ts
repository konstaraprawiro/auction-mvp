import { z } from 'zod';

import { requireBoundAdminUser } from '@/server/auth/guards';
import { listAdminAuditLogs } from '@/server/admin/read-service';
import { jsonError, jsonOk } from '@/server/shared/http';

const querySchema = z.object({
  targetId: z.string().uuid().optional(),
  targetType: z.enum(['AUCTION', 'WALLET', 'USER']).optional(),
  adminUserId: z.string().uuid().optional(),
  actorQuery: z.string().trim().min(1).max(255).optional(),
  targetQuery: z.string().trim().min(1).max(255).optional(),
  action: z.enum(['AUCTION_CREATE', 'AUCTION_UPDATE', 'AUCTION_START', 'AUCTION_END', 'CREDIT_ADJUST']).optional(),
  recentWindow: z.enum(['1h', '24h', '7d', '30d']).optional(),
  limit: z.coerce.number().int().positive().max(200).optional(),
});

export async function GET(request: Request) {
  try {
    await requireBoundAdminUser(request);

    const { searchParams } = new URL(request.url);
    const filters = querySchema.parse({
      targetId: searchParams.get('targetId') ?? undefined,
      targetType: searchParams.get('targetType') ?? undefined,
      adminUserId: searchParams.get('adminUserId') ?? undefined,
      actorQuery: searchParams.get('actorQuery') ?? undefined,
      targetQuery: searchParams.get('targetQuery') ?? undefined,
      action: searchParams.get('action') ?? undefined,
      recentWindow: searchParams.get('recentWindow') ?? undefined,
      limit: searchParams.get('limit') ?? undefined,
    });

    const logs = await listAdminAuditLogs(filters);

    return jsonOk({ logs });
  } catch (error) {
    return jsonError(error);
  }
}

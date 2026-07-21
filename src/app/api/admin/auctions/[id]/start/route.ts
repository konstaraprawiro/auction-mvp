import { requireBoundAdminUser } from '@/server/auth/guards';
import { startAuction } from '@/server/admin/service';
import { jsonError, jsonOk } from '@/server/shared/http';
import { auctionIdSchema } from '@/server/validation/auction';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const adminUser = await requireBoundAdminUser(request);
    const params = auctionIdSchema.parse(await context.params);
    const result = await startAuction({
      auctionId: params.id,
      actorUserId: adminUser.id,
    });

    return jsonOk({ result });
  } catch (error) {
    return jsonError(error);
  }
}

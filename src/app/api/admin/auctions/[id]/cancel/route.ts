import { cancelAuction } from '@/server/admin/service';
import { requireBoundAdminUser } from '@/server/auth/guards';
import { jsonError, jsonOk } from '@/server/shared/http';
import { auctionIdSchema, cancelAuctionSchema } from '@/server/validation/auction';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const adminUser = await requireBoundAdminUser(request);
    const params = auctionIdSchema.parse(await context.params);
    const body = cancelAuctionSchema.parse(await request.json());
    const result = await cancelAuction({
      auctionId: params.id,
      actorUserId: adminUser.id,
      reason: body.reason,
    });

    return jsonOk({ result });
  } catch (error) {
    return jsonError(error);
  }
}

import { requireBoundAdminUser } from '@/server/auth/guards';
import { updateAuction } from '@/server/auctions/service';
import { jsonError, jsonOk } from '@/server/shared/http';
import { auctionIdSchema, updateAuctionSchema } from '@/server/validation/auction';

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const adminUser = await requireBoundAdminUser(request);
    const params = auctionIdSchema.parse(await context.params);
    const body = updateAuctionSchema.parse(await request.json());
    const result = await updateAuction({
      actorUserId: adminUser.id,
      auctionId: params.id,
      patch: body,
    });

    return jsonOk({ result });
  } catch (error) {
    return jsonError(error);
  }
}

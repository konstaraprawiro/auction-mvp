import { requireBoundAdminUser } from '@/server/auth/guards';
import { endAuction } from '@/server/admin/service';
import { jsonError, jsonOk } from '@/server/shared/http';
import { auctionIdSchema, endAuctionSchema } from '@/server/validation/auction';

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const adminUser = await requireBoundAdminUser(request);
    const params = auctionIdSchema.parse(await context.params);
    const body = endAuctionSchema.parse(await request.json());
    const result = await endAuction({
      auctionId: params.id,
      actorUserId: adminUser.id,
      reason: body.reason,
    });

    return jsonOk({ result });
  } catch (error) {
    return jsonError(error);
  }
}

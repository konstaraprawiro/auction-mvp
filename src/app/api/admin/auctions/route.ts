import { requireBoundAdminUser } from '@/server/auth/guards';
import { createAuction } from '@/server/auctions/service';
import { jsonError, jsonOk } from '@/server/shared/http';
import { createAuctionSchema } from '@/server/validation/auction';

export async function POST(request: Request) {
  try {
    const adminUser = await requireBoundAdminUser(request);
    const body = createAuctionSchema.parse(await request.json());
    const result = await createAuction({
      actorUserId: adminUser.id,
      ...body,
    });

    return jsonOk({ result });
  } catch (error) {
    return jsonError(error);
  }
}

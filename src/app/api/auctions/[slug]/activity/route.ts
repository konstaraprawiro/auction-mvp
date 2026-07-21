import { getAuctionActivity } from '@/server/auctions/service';
import { jsonError, jsonOk } from '@/server/shared/http';
import { auctionSlugSchema } from '@/server/validation/auction';

export async function GET(_request: Request, context: { params: Promise<{ slug: string }> }) {
  try {
    const params = auctionSlugSchema.parse(await context.params);
    const activity = await getAuctionActivity(params.slug);

    if (!activity) {
      return jsonOk({ error: 'NOT_FOUND' }, { status: 404 });
    }

    return jsonOk({ activity });
  } catch (error) {
    return jsonError(error);
  }
}

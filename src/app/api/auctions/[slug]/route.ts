import { getAuctionActivity, getPublicAuctionBySlug } from '@/server/auctions/service';
import { jsonError, jsonOk } from '@/server/shared/http';
import { auctionSlugSchema } from '@/server/validation/auction';

export async function GET(_request: Request, context: { params: Promise<{ slug: string }> }) {
  try {
    const params = auctionSlugSchema.parse(await context.params);
    const auction = await getPublicAuctionBySlug(params.slug);

    if (!auction) {
      return jsonOk({ error: 'NOT_FOUND' }, { status: 404 });
    }

    const activity = (await getAuctionActivity(params.slug)) ?? [];

    return jsonOk({ auction, activity });
  } catch (error) {
    return jsonError(error);
  }
}

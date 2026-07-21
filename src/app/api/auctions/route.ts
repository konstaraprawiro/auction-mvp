import { listPublicAuctions } from '@/server/auctions/service';
import { jsonError, jsonOk } from '@/server/shared/http';

export async function GET() {
  try {
    const auctions = await listPublicAuctions();
    return jsonOk({ auctions });
  } catch (error) {
    return jsonError(error);
  }
}

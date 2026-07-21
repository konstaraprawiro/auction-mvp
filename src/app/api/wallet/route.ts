import { requireBoundSessionUser } from '@/server/auth/guards';
import { jsonError, jsonOk } from '@/server/shared/http';
import { getWalletByUserId } from '@/server/wallet/service';

export async function GET(request: Request) {
  try {
    const user = await requireBoundSessionUser(request);
    const wallet = await getWalletByUserId(user.id);

    return jsonOk({ wallet });
  } catch (error) {
    return jsonError(error);
  }
}

import { requireBoundSessionUser } from '@/server/auth/guards';
import { jsonError, jsonOk } from '@/server/shared/http';
import { getWalletLedgerByUserId } from '@/server/wallet/service';

export async function GET(request: Request) {
  try {
    const user = await requireBoundSessionUser(request);
    const entries = await getWalletLedgerByUserId(user.id);

    return jsonOk({ entries });
  } catch (error) {
    return jsonError(error);
  }
}

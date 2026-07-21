import { env } from '@/lib/env';
import { finalizeDueAuctions } from '@/server/admin/service';
import { ForbiddenAppError } from '@/server/shared/errors';
import { jsonError, jsonOk } from '@/server/shared/http';

export async function POST(request: Request) {
  try {
    const secret = request.headers.get('x-cron-shared-secret');

    if (secret !== env.CRON_SHARED_SECRET) {
      throw new ForbiddenAppError('Invalid cron secret');
    }

    const result = await finalizeDueAuctions({ limit: env.FINALIZER_BATCH_SIZE });
    return jsonOk({ result });
  } catch (error) {
    return jsonError(error);
  }
}

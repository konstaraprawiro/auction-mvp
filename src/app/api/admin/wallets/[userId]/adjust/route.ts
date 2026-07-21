import { requireBoundAdminUser } from '@/server/auth/guards';
import { jsonError, jsonOk } from '@/server/shared/http';
import { adjustCredits } from '@/server/wallet/service';
import { creditAdjustmentSchema } from '@/server/validation/wallet';

export async function POST(request: Request, context: { params: Promise<{ userId: string }> }) {
  try {
    const adminUser = await requireBoundAdminUser(request);
    const params = await context.params;
    const body = creditAdjustmentSchema.parse({
      ...(await request.json()),
      userId: params.userId,
      idempotencyKey: request.headers.get('Idempotency-Key') ?? '',
    });

    const result = await adjustCredits({
      actorUserId: adminUser.id,
      ...body,
    });

    return jsonOk({ result });
  } catch (error) {
    return jsonError(error);
  }
}

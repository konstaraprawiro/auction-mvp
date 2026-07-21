import { z } from 'zod';

import { searchAdminUsersByEmail } from '@/server/admin/read-service';
import { requireBoundAdminUser } from '@/server/auth/guards';
import { jsonError, jsonOk } from '@/server/shared/http';

const querySchema = z.object({
  email: z.string().trim().min(3).max(255),
});

export async function GET(request: Request) {
  try {
    await requireBoundAdminUser(request);

    const { searchParams } = new URL(request.url);
    const { email } = querySchema.parse({
      email: searchParams.get('email') ?? '',
    });

    const users = await searchAdminUsersByEmail(email);

    return jsonOk({ users });
  } catch (error) {
    return jsonError(error);
  }
}

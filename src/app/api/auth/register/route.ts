import { registerUser } from '@/server/auth/service';
import { jsonError, jsonOk } from '@/server/shared/http';
import { registerSchema } from '@/server/validation/auth';

export async function POST(request: Request) {
  try {
    const body = registerSchema.parse(await request.json());
    const result = await registerUser(body);

    return jsonOk({
      message: 'User registered',
      user: result,
    }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}

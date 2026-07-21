import { NotImplementedAppError } from '@/server/shared/errors';
import { jsonError } from '@/server/shared/http';
import { loginSchema } from '@/server/validation/auth';

export async function POST(request: Request) {
  try {
    loginSchema.parse(await request.json());
    throw new NotImplementedAppError('TODO: complete Auth.js credentials sign-in flow from the login page.');
  } catch (error) {
    return jsonError(error);
  }
}

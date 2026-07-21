import { NotImplementedAppError } from '@/server/shared/errors';
import { jsonError } from '@/server/shared/http';

export async function POST() {
  try {
    throw new NotImplementedAppError('TODO: complete logout via Auth.js signOut or protected server action.');
  } catch (error) {
    return jsonError(error);
  }
}

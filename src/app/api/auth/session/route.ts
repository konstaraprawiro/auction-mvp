import { auth } from '@/auth';
import { jsonError, jsonOk } from '@/server/shared/http';

export async function GET() {
  try {
    const session = await auth();
    return jsonOk({ session });
  } catch (error) {
    return jsonError(error);
  }
}

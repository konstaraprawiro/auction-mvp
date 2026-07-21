import { randomUUID } from 'node:crypto';

export function getRequestId(value?: string | null) {
  return value?.trim() || randomUUID();
}

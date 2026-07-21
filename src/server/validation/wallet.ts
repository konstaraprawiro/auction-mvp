import { z } from 'zod';

export const creditAdjustmentSchema = z.object({
  userId: z.string().uuid(),
  amountCredits: z.number().int().refine((value) => value !== 0, {
    message: 'amountCredits must not be zero',
  }),
  reason: z.string().min(3).max(255),
  note: z.string().max(1000).optional(),
  idempotencyKey: z.string().min(8).max(255),
});

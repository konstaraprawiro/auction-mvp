import { z } from 'zod';

const adminActionReasonSchema = z.string().trim().min(3).max(255);

export const auctionIdSchema = z.object({
  id: z.string().uuid(),
});

export const auctionSlugSchema = z.object({
  slug: z.string().min(1).max(120),
});

export const createAuctionSchema = z.object({
  slug: z.string().min(3).max(120).regex(/^[a-z0-9-]+$/),
  title: z.string().min(3).max(255),
  description: z.string().min(10).max(5000),
  imageUrl: z.string().url().max(2048).nullable().optional(),
  retailPriceCents: z.number().int().positive(),
  startPriceCents: z.number().int().min(0),
  scheduledStartAt: z.string().datetime().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),
});

export const updateAuctionSchema = createAuctionSchema.partial().extend({
  publicationState: z.enum(['DRAFT', 'SCHEDULED']).optional(),
});

export const endAuctionSchema = z.object({
  reason: adminActionReasonSchema,
});

export const cancelAuctionSchema = z.object({
  reason: adminActionReasonSchema,
});

export const placeBidSchema = z.object({
  auctionId: z.string().uuid(),
  idempotencyKey: z.string().min(8).max(255),
});

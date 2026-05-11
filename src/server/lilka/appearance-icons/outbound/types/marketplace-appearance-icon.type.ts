import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { z } from 'zod';

export const MarketplaceAppearanceIconPayloadSchema = z.object({
  id: UuidSchema.optional(),
  marketplaceId: UuidSchema.optional(),
  name: z.string().min(1),
  description: z.string().nullable().optional(),
  definition: z.record(z.string(), z.unknown()),
  assets: z.record(z.string(), z.string()),
  fallback: z.record(z.string(), z.unknown()).nullable().optional(),
});

export const MarketplaceAppearanceIconSearchResponseSchema = z.array(MarketplaceAppearanceIconPayloadSchema);

export const MarketplaceAppearanceIconPublishPayloadSchema = z.object({
  marketplaceId: UuidSchema.optional(),
  name: z.string().min(1),
  description: z.string().nullable().optional(),
  definition: z.record(z.string(), z.unknown()),
  assets: z.record(z.string(), z.string()),
  fallback: z.record(z.string(), z.unknown()).nullable().optional(),
});

export type MarketplaceAppearanceIconPayload = z.infer<typeof MarketplaceAppearanceIconPayloadSchema>;
export type MarketplaceAppearanceIconPublishPayload = z.infer<typeof MarketplaceAppearanceIconPublishPayloadSchema>;

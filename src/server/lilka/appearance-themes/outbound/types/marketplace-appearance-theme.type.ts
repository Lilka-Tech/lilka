import { UuidSchema } from '@/server/shared/zod/uuid.schema';
import { NullableUuidSchema } from '@/server/shared/zod/zod.schema';
import { z } from 'zod';

export const MarketplaceAppearanceThemePayloadSchema = z.object({
  id: UuidSchema,
  marketplaceId: NullableUuidSchema,
  name: z.string().min(1),
  description: z.string().nullable().optional(),
  tokens: z.record(z.string(), z.string()),
  background: z.record(z.string(), z.unknown()).nullable().optional(),
  ui: z.record(z.string(), z.unknown()).nullable().optional(),
  editor: z.record(z.string(), z.unknown()).nullable().optional(),
  preview: z.record(z.string(), z.unknown()).nullable().optional(),
});

export const MarketplaceAppearanceThemeSearchResponseSchema = z.array(MarketplaceAppearanceThemePayloadSchema);

export const MarketplaceAppearanceThemePublishPayloadSchema = z.object({
  marketplaceId: NullableUuidSchema,
  name: z.string().min(1),
  description: z.string().nullable().optional(),
  tokens: z.record(z.string(), z.string()),
  background: z.record(z.string(), z.unknown()).nullable().optional(),
  ui: z.record(z.string(), z.unknown()).nullable().optional(),
  editor: z.record(z.string(), z.unknown()).nullable().optional(),
  preview: z.record(z.string(), z.unknown()).nullable().optional(),
});

export type MarketplaceAppearanceThemePayload = z.infer<typeof MarketplaceAppearanceThemePayloadSchema>;
export type MarketplaceAppearanceThemePublishPayload = z.infer<typeof MarketplaceAppearanceThemePublishPayloadSchema>;

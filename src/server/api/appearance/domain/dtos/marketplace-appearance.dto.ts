import { z } from 'zod';
import { MarketplaceVersionSchema } from '@/server/shared/marketplace/policies/publication-version.policy';

export const MarketplaceAppearanceThemePayloadSchema = z.object({
  marketplaceId: z.string().nullable().optional(),
  version: MarketplaceVersionSchema.nullable().optional(),
  artifactId: z.uuid().nullable().optional(),
  name: z.string().min(1),
  description: z.string().nullable().optional(),
  tokens: z.record(z.string(), z.string()),
  background: z.record(z.string(), z.unknown()).nullable().optional(),
  ui: z.record(z.string(), z.unknown()).nullable().optional(),
  editor: z.record(z.string(), z.unknown()).nullable().optional(),
  preview: z.record(z.string(), z.unknown()).nullable().optional(),
  publisherId: z.string().nullable().optional(),
  status: z.string().optional(),
  publishedAt: z.coerce.date().nullable().optional(),
});

export const MarketplaceAppearanceThemeResponseSchema = MarketplaceAppearanceThemePayloadSchema.extend({
  id: z.uuid(),
  marketplaceId: z.string(),
});

export const MarketplaceAppearanceIconPayloadSchema = z.object({
  marketplaceId: z.string().nullable().optional(),
  version: MarketplaceVersionSchema.nullable().optional(),
  artifactId: z.uuid().nullable().optional(),
  name: z.string().min(1),
  description: z.string().nullable().optional(),
  definition: z.record(z.string(), z.unknown()),
  assets: z.record(z.string(), z.string()),
  fallback: z.record(z.string(), z.unknown()).nullable().optional(),
  publisherId: z.string().nullable().optional(),
  status: z.string().optional(),
  publishedAt: z.coerce.date().nullable().optional(),
});

export const MarketplaceAppearanceIconResponseSchema = MarketplaceAppearanceIconPayloadSchema.extend({
  id: z.uuid(),
  marketplaceId: z.string(),
});

export type MarketplaceAppearanceThemePayload = z.infer<typeof MarketplaceAppearanceThemePayloadSchema>;
export type MarketplaceAppearanceThemeResponse = z.infer<typeof MarketplaceAppearanceThemeResponseSchema>;
export type MarketplaceAppearanceIconPayload = z.infer<typeof MarketplaceAppearanceIconPayloadSchema>;
export type MarketplaceAppearanceIconResponse = z.infer<typeof MarketplaceAppearanceIconResponseSchema>;

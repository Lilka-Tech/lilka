import { z } from 'zod';
import { MarketplaceVersionSchema } from '@/server/shared/marketplace/policies/publication-version.policy';
import {
  MarketplaceAppearanceIconPayloadSchema,
  MarketplaceAppearanceIconResponseSchema,
  MarketplaceAppearanceThemePayloadSchema,
  MarketplaceAppearanceThemeResponseSchema,
} from '../../domain/dtos/marketplace-appearance.dto';

export const AppearanceThemePayloadSchema = MarketplaceAppearanceThemePayloadSchema.omit({
  publisherId: true,
  artifactId: true,
  status: true,
  publishedAt: true,
}).extend({ version: MarketplaceVersionSchema });
export const AppearanceThemeResponseSchema = MarketplaceAppearanceThemeResponseSchema;
export const AppearanceIconPayloadSchema = MarketplaceAppearanceIconPayloadSchema.omit({
  publisherId: true,
  artifactId: true,
  status: true,
  publishedAt: true,
}).extend({ version: MarketplaceVersionSchema });
export const AppearanceIconResponseSchema = MarketplaceAppearanceIconResponseSchema;
export type AppearanceThemePayload = z.infer<typeof AppearanceThemePayloadSchema>;
export type AppearanceIconPayload = z.infer<typeof AppearanceIconPayloadSchema>;

export const BrowseAppearanceInputSchema = z.object({
  query: z.string().optional().default(''),
  limit: z.number().int().min(1).max(100).default(50),
});
export type BrowseAppearanceInput = z.infer<typeof BrowseAppearanceInputSchema>;

export const AppearanceCatalogListingOutputSchema = z.object({
  id: z.string(),
  marketplaceId: z.string(),
  version: z.string().nullable().optional(),
  name: z.string(),
  description: z.string(),
  publisherId: z.string().nullable(),
  source: z.string(),
  price: z.number(),
  currency: z.string(),
  status: z.string(),
  tags: z.array(z.string()),
  downloadCount: z.number(),
  publishedAt: z.string().nullable(),
});
export type AppearanceCatalogListingOutput = z.infer<typeof AppearanceCatalogListingOutputSchema>;

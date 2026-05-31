import { z } from 'zod';
import {
  type MarketplaceAppearanceIconPayload,
  MarketplaceAppearanceIconPayloadSchema,
  MarketplaceAppearanceIconResponseSchema,
  type MarketplaceAppearanceThemePayload,
  MarketplaceAppearanceThemePayloadSchema,
  MarketplaceAppearanceThemeResponseSchema,
} from '../../domain/dtos/marketplace-appearance.dto';

export const AppearanceThemePayloadSchema = MarketplaceAppearanceThemePayloadSchema;
export const AppearanceThemeResponseSchema = MarketplaceAppearanceThemeResponseSchema;
export const AppearanceIconPayloadSchema = MarketplaceAppearanceIconPayloadSchema;
export const AppearanceIconResponseSchema = MarketplaceAppearanceIconResponseSchema;
export type AppearanceThemePayload = MarketplaceAppearanceThemePayload;
export type AppearanceIconPayload = MarketplaceAppearanceIconPayload;

export const BrowseAppearanceInputSchema = z.object({
  query: z.string().optional().default(''),
  limit: z.number().int().min(1).max(100).default(50),
});
export type BrowseAppearanceInput = z.infer<typeof BrowseAppearanceInputSchema>;

export const AppearanceCatalogListingOutputSchema = z.object({
  id: z.string(),
  marketplaceId: z.string(),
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

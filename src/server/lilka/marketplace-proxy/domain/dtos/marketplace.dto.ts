import { z } from 'zod';
import { MarketplaceArtifactSchema, MarketplaceListingTypeSchema } from '@/server/shared/schemas/marketplace-artifact-schemas';

export const ListingTypeSchema = MarketplaceListingTypeSchema;
export const ListingStatusSchema = z.enum(['draft', 'published', 'unlisted']);

export const ListingSummarySchema = z.object({
  id: z.string(),
  sellerId: z.string().nullable(),
  sellerName: z.string(),
  sellerAvatarUrl: z.string().nullable(),
  type: ListingTypeSchema,
  title: z.string(),
  description: z.string(),
  tags: z.array(z.string()),
  price: z.number(),
  currency: z.string(),
  status: ListingStatusSchema,
  downloadCount: z.number(),
  createdAt: z.string(),
  publishedAt: z.string().nullable(),
});

export const ListingDetailSchema = ListingSummarySchema;

export const BrowseListingsInputSchema = z.object({
  page: z.number().int().min(1).default(1),
  limit: z.number().int().min(1).max(50).default(20),
  type: ListingTypeSchema.optional(),
  tag: z.string().optional(),
});

export const BrowseListingsOutputSchema = z.object({
  listings: z.array(ListingSummarySchema),
  total: z.number(),
  page: z.number(),
});

export const SearchListingsInputSchema = z.object({
  query: z.string(),
  type: ListingTypeSchema.optional(),
  limit: z.number().int().min(1).max(50).default(20),
});

export const PublishListingInputSchema = z.object({
  type: ListingTypeSchema,
  title: z.string().min(1).max(200),
  description: z.string().min(1),
  tags: z.array(z.string()).max(10).default([]),
  price: z.number().int().min(0).default(0),
  currency: z.string().default('usd'),
  /**
   * Tier-0: snapshot imutável conforme LilkaPackageSchema. O cliente chama
   * `packageRouter.exportAgency/Agent/Skill` para materializar antes de
   * publicar; o marketplace armazena o blob congelado.
   */
  packageJson: MarketplaceArtifactSchema,
});

export const PublishListingOutputSchema = ListingDetailSchema;

export const InstallPackageInputSchema = z.object({
  listingId: z.string(),
});

export const InstallPackageOutputSchema = z.object({
  success: z.boolean(),
  type: ListingTypeSchema,
  createdIds: z.record(z.string(), z.array(z.string())),
  warnings: z.array(z.string()),
  appliedAppearanceId: z.string().nullable().optional(),
});

export { MarketplaceArtifactSchema };

export type ListingSummary = z.infer<typeof ListingSummarySchema>;
export type ListingDetail = z.infer<typeof ListingDetailSchema>;
export type BrowseListingsInput = z.infer<typeof BrowseListingsInputSchema>;
export type BrowseListingsOutput = z.infer<typeof BrowseListingsOutputSchema>;
export type SearchListingsInput = z.infer<typeof SearchListingsInputSchema>;
export type PublishListingInput = z.input<typeof PublishListingInputSchema>;
export type PublishListingOutput = z.infer<typeof PublishListingOutputSchema>;
export type InstallPackageInput = z.infer<typeof InstallPackageInputSchema>;
export type InstallPackageOutput = z.infer<typeof InstallPackageOutputSchema>;

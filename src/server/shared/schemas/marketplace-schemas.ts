import { z } from 'zod';
import { MarketplaceArtifactSchema, MarketplaceListingTypeSchema } from './marketplace-artifact-schemas';

export const CreateListingInputSchema = z.object({
  type: MarketplaceListingTypeSchema,
  title: z.string().min(1).max(200),
  description: z.string().min(1),
  tags: z.array(z.string()).max(10).default([]),
  price: z.number().int().min(0).default(0),
  currency: z.string().default('usd'),
  packageJson: MarketplaceArtifactSchema,
});

export const UpdateListingInputSchema = z.object({
  id: z.string().uuid(),
  title: z.string().min(1).max(200).optional(),
  description: z.string().min(1).optional(),
  tags: z.array(z.string()).max(10).optional(),
  price: z.number().int().min(0).optional(),
  packageJson: MarketplaceArtifactSchema.optional(),
});

export const ListingOutputSchema = z.object({
  id: z.string(),
  sellerId: z.string().nullable(),
  sellerName: z.string(),
  sellerAvatarUrl: z.string().nullable(),
  type: MarketplaceListingTypeSchema,
  title: z.string(),
  description: z.string(),
  tags: z.array(z.string()),
  price: z.number(),
  currency: z.string(),
  status: z.enum(['draft', 'published', 'unlisted']),
  downloadCount: z.number(),
  createdAt: z.string(),
  publishedAt: z.string().nullable(),
});

export const BrowseListingsInputSchema = z.object({
  page: z.number().int().min(1).default(1),
  limit: z.number().int().min(1).max(50).default(20),
  type: MarketplaceListingTypeSchema.optional(),
  tag: z.string().optional(),
});

export const BrowseListingsOutputSchema = z.object({
  listings: z.array(ListingOutputSchema),
  total: z.number(),
  page: z.number(),
});

export const MarketplaceUserOutputSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  email: z.string(),
  avatarUrl: z.string().nullable(),
  bio: z.string().nullable(),
});

export const SellerProfileOutputSchema = MarketplaceUserOutputSchema.extend({
  listingsCount: z.number(),
});

export const UpdateProfileInputSchema = z.object({
  displayName: z.string().min(1).optional(),
  bio: z.string().optional(),
  avatarUrl: z.string().url().nullable().optional(),
});

export type CreateListingInput = z.input<typeof CreateListingInputSchema>;
export type UpdateListingInput = z.input<typeof UpdateListingInputSchema>;
export type ListingOutput = z.infer<typeof ListingOutputSchema>;
export type BrowseListingsInput = z.infer<typeof BrowseListingsInputSchema>;
export type BrowseListingsOutput = z.infer<typeof BrowseListingsOutputSchema>;
export type MarketplaceUserOutput = z.infer<typeof MarketplaceUserOutputSchema>;
export type SellerProfileOutput = z.infer<typeof SellerProfileOutputSchema>;
export type UpdateProfileInput = z.infer<typeof UpdateProfileInputSchema>;

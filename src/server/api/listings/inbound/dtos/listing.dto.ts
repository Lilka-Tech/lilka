import { z } from 'zod';

export const ListingTypeSchema = z.enum(['agency', 'agent', 'skill', 'theme', 'iconTheme']);
export type ListingType = z.infer<typeof ListingTypeSchema>;

export const ListingStatusSchema = z.enum(['draft', 'published', 'unlisted']);
export type ListingStatus = z.infer<typeof ListingStatusSchema>;

export const BrowseListingsInputSchema = z.object({
  type: ListingTypeSchema.optional(),
  page: z.number().int().min(1).default(1),
  limit: z.number().int().min(1).max(100).default(20),
});
export type BrowseListingsInput = z.infer<typeof BrowseListingsInputSchema>;

export const CreateListingInputSchema = z.object({
  type: ListingTypeSchema,
  title: z.string().min(1),
  description: z.string().min(1),
  tags: z.array(z.string()).default([]),
  price: z.number().min(0).default(0),
  currency: z.string().default('USD'),
  packageJson: z.record(z.string(), z.unknown()),
});
export type CreateListingInput = z.infer<typeof CreateListingInputSchema>;

export const UpdateListingInputSchema = z.object({
  id: z.string(),
  title: z.string().min(1).optional(),
  description: z.string().min(1).optional(),
  tags: z.array(z.string()).optional(),
  price: z.number().min(0).optional(),
  packageJson: z.record(z.string(), z.unknown()).optional(),
});
export type UpdateListingInput = z.infer<typeof UpdateListingInputSchema>;

export const ListingOutputSchema = z.object({
  id: z.string(),
  publisherId: z.string(),
  publisherName: z.string(),
  publisherAvatarUrl: z.string().nullable(),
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
export type ListingOutput = z.infer<typeof ListingOutputSchema>;

export const BrowseListingsOutputSchema = z.object({
  listings: z.array(ListingOutputSchema),
  total: z.number(),
  page: z.number(),
});

export const ListingIdInputSchema = z.string();

export const ListingMutationInputSchema = z.object({ id: z.string() });
export type ListingMutationInput = z.infer<typeof ListingMutationInputSchema>;

export const MutationSuccessSchema = z.object({ success: z.boolean() });

export const MarketplaceArtifactSchema = z.object({
  type: ListingTypeSchema,
  manifest: z.record(z.string(), z.unknown()),
});
export type MarketplaceArtifact = z.infer<typeof MarketplaceArtifactSchema>;

export type BrowseListingsFilter = z.infer<typeof BrowseListingsInputSchema>;

export type PackageArtifactAccessListing = {
  id: string;
  sellerId: string;
  status: string;
  price: number;
  type: string;
  packageJson: Record<string, unknown>;
};

import { z } from 'zod';
import { BrowseListingsInputSchema, CreateListingInputSchema, ListingOutputSchema, UpdateListingInputSchema } from '../../../shared/schemas/marketplace.schema';
import { MarketplaceListingTypeSchema } from '../../../shared/schemas/marketplace-artifact.schema';

export { BrowseListingsInputSchema, CreateListingInputSchema, ListingOutputSchema, UpdateListingInputSchema };
export type BrowseListingsInput = z.infer<typeof BrowseListingsInputSchema>;
export type CreateListingInput = z.infer<typeof CreateListingInputSchema>;
export type ListingOutput = z.infer<typeof ListingOutputSchema>;
export type UpdateListingInput = z.infer<typeof UpdateListingInputSchema>;

export const ListingIdInputSchema = z.string();
export type ListingIdInput = z.infer<typeof ListingIdInputSchema>;

export const ListingMutationInputSchema = z.object({
  id: ListingIdInputSchema,
});
export type ListingMutationInput = z.infer<typeof ListingMutationInputSchema>;

export const ListingMutationSuccessResponseSchema = z.object({
  success: z.boolean(),
});
export type ListingMutationSuccessResponse = z.infer<typeof ListingMutationSuccessResponseSchema>;

export const BrowseListingsFilterSchema = z.object({
  type: MarketplaceListingTypeSchema.optional(),
  page: z.number(),
  limit: z.number(),
});
export type BrowseListingsFilter = z.infer<typeof BrowseListingsFilterSchema>;

export const MarketplaceContextSchema = z.object({
  userId: z.string().nullable(),
  externalIdentity: z.string().nullable().optional(),
  displayName: z.string().optional(),
  email: z.string().optional(),
  avatarUrl: z.string().nullable().optional(),
});
export type MarketplaceContext = z.infer<typeof MarketplaceContextSchema>;

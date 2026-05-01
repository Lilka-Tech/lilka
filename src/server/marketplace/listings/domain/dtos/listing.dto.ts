import { z } from 'zod';
import { MarketplaceListingTypeSchema } from '@/server/shared/schemas/marketplace-artifact-schemas';

export type { BrowseListingsInput, CreateListingInput, ListingOutput, UpdateListingInput } from '@/server/shared/schemas/marketplace-schemas';
export {
  BrowseListingsInputSchema,
  CreateListingInputSchema,
  UpdateListingInputSchema,
} from '@/server/shared/schemas/marketplace-schemas';

export const BrowseListingsFilterSchema = z.object({
  type: MarketplaceListingTypeSchema.optional(),
  page: z.number(),
  limit: z.number(),
});
export type BrowseListingsFilter = z.infer<typeof BrowseListingsFilterSchema>;

export const MarketplaceContextSchema = z.object({
  sellerId: z.string().nullable(),
});
export type MarketplaceContext = z.infer<typeof MarketplaceContextSchema>;

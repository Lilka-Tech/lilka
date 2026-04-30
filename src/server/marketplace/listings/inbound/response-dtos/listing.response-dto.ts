import { z } from 'zod';
import { MarketplaceListingTypeSchema } from '@/server/shared/schemas/marketplace-artifact-schemas';

export class ListingResponseDto {
  static ListingResponse = z.object({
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

  static ListingListResponse = z.array(ListingResponseDto.ListingResponse);

  static BrowseListingsResponse = z.object({
    listings: ListingResponseDto.ListingListResponse,
    total: z.number(),
    page: z.number(),
  });

  static MarketplaceUserResponse = z.object({
    id: z.string(),
    displayName: z.string(),
    email: z.string(),
    avatarUrl: z.string().nullable(),
    bio: z.string().nullable(),
  });

  static SellerProfileResponse = ListingResponseDto.MarketplaceUserResponse.extend({
    listingsCount: z.number(),
  });
}

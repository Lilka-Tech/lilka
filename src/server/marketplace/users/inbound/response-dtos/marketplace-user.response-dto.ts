import { z } from 'zod';

export class MarketplaceUserResponseDto {
  static MarketplaceUserResponse = z.object({
    id: z.string(),
    displayName: z.string(),
    email: z.string(),
    avatarUrl: z.string().nullable(),
    bio: z.string().nullable(),
  });

  static SellerProfileResponse = MarketplaceUserResponseDto.MarketplaceUserResponse.extend({
    listingsCount: z.number(),
  });
}

import { MarketplaceUserOutputSchema, SellerProfileOutputSchema } from '@/server/shared/schemas/marketplace-schemas';

export class MarketplaceUserResponseDto {
  static MarketplaceUserResponse = MarketplaceUserOutputSchema;

  static SellerProfileResponse = SellerProfileOutputSchema;
}

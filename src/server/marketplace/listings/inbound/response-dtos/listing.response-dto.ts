import {
  BrowseListingsOutputSchema,
  ListingOutputSchema,
  MarketplaceUserOutputSchema,
  SellerProfileOutputSchema,
} from '@/server/shared/schemas/marketplace-schemas';

export class ListingResponseDto {
  static ListingResponse = ListingOutputSchema;

  static ListingListResponse = ListingResponseDto.ListingResponse.array();

  static BrowseListingsResponse = BrowseListingsOutputSchema;

  static MarketplaceUserResponse = MarketplaceUserOutputSchema;

  static SellerProfileResponse = SellerProfileOutputSchema;
}

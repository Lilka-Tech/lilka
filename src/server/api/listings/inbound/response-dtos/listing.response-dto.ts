import { BrowseListingsOutputSchema, ListingOutputSchema } from '../../../shared/schemas/marketplace.schema';

export class ListingResponseDto {
  static ListingResponse = ListingOutputSchema;

  static ListingListResponse = ListingResponseDto.ListingResponse.array();

  static BrowseListingsResponse = BrowseListingsOutputSchema;
}

import {
  BrowseListingsInputSchema,
  BrowseListingsOutputSchema,
  InstallPackageInputSchema,
  InstallPackageOutputSchema,
  ListingSummarySchema,
  PublishListingInputSchema,
  SearchListingsInputSchema,
} from '../../domain/dtos/marketplace.dto';

export class MarketplaceResponseDto {
  static BrowseListingsInput = BrowseListingsInputSchema;
  static BrowseListingsOutput = BrowseListingsOutputSchema;
  static SearchListingsInput = SearchListingsInputSchema;
  static SearchListingsOutput = BrowseListingsOutputSchema;
  static ListingDetail = ListingSummarySchema;
  static PublishListingInput = PublishListingInputSchema;
  static PublishListingOutput = ListingSummarySchema;
  static InstallPackageInput = InstallPackageInputSchema;
  static InstallPackageOutput = InstallPackageOutputSchema;
}

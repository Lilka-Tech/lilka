import {
  BrowseListingsInputSchema,
  BrowseListingsOutputSchema,
  InstallPackageInputSchema,
  InstallPackageOutputSchema,
  ListingDetailSchema,
  PublishListingInputSchema,
  PublishListingOutputSchema,
  SearchListingsInputSchema,
} from '../../domain/dtos/marketplace.dto';

export class MarketplaceResponseDto {
  static BrowseListingsInput = BrowseListingsInputSchema;
  static BrowseListingsOutput = BrowseListingsOutputSchema;
  static SearchListingsInput = SearchListingsInputSchema;
  static SearchListingsOutput = BrowseListingsOutputSchema;
  static ListingDetail = ListingDetailSchema;
  static PublishListingInput = PublishListingInputSchema;
  static PublishListingOutput = PublishListingOutputSchema;
  static InstallPackageInput = InstallPackageInputSchema;
  static InstallPackageOutput = InstallPackageOutputSchema;
}

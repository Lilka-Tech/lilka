import {
  BrowseListingsInputSchema,
  BrowseListingsOutputSchema,
  InstallPackageInputSchema,
  InstallPackageOutputSchema,
  ListingDetailSchema,
  PublishListingInputSchema,
  PublishListingOutputSchema,
  SearchListingsInputSchema,
} from '../../domain/types/marketplace.types';

/**
 * Static schema aggregator for the marketplace proxy router. Keeps the
 * zod schemas referenced by `nestjs-trpc` decorators side-by-side (the
 * generator requires top-level imports of schema identifiers).
 */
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

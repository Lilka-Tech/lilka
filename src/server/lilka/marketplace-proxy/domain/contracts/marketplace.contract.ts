import type {
  BrowseListingsInput,
  BrowseListingsOutput,
  InstallPackageInput,
  InstallPackageOutput,
  ListingDetail,
  PublishListingInput,
  PublishListingOutput,
  SearchListingsInput,
} from '../types/marketplace.types';

/**
 * Port for talking to the standalone marketplace server.
 *
 * The lilka app does not own marketplace data — it defers to the marketplace
 * tRPC server (port 3001) for listing persistence, publishing, and package
 * retrieval. This contract keeps that coupling explicit and testable: the
 * inbound marketplace-proxy router depends on the abstraction, the HTTP
 * adapter implements the over-the-wire calls.
 */
export abstract class MarketplaceContract {
  abstract listListings(input: BrowseListingsInput): Promise<BrowseListingsOutput>;
  abstract searchListings(input: SearchListingsInput): Promise<BrowseListingsOutput>;
  abstract getListing(listingId: string): Promise<ListingDetail>;
  abstract publishListing(input: PublishListingInput): Promise<PublishListingOutput>;
  abstract downloadPackage(listingId: string): Promise<Record<string, unknown>>;
  abstract installPackage(input: InstallPackageInput): Promise<InstallPackageOutput>;
}

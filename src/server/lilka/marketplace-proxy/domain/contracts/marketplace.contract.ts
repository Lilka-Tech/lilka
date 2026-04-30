import type { MarketplaceArtifact } from '@/server/shared/schemas/marketplace-artifact-schemas';
import type {
  BrowseListingsInput,
  BrowseListingsOutput,
  InstallPackageInput,
  InstallPackageOutput,
  ListingDetail,
  PublishListingInput,
  PublishListingOutput,
  SearchListingsInput,
} from '../dtos/marketplace.dto';

export abstract class MarketplaceContract {
  abstract listListings(input: BrowseListingsInput): Promise<BrowseListingsOutput>;
  abstract searchListings(input: SearchListingsInput): Promise<BrowseListingsOutput>;
  abstract getListing(listingId: string): Promise<ListingDetail>;
  abstract publishListing(input: PublishListingInput): Promise<PublishListingOutput>;
  abstract downloadPackage(listingId: string): Promise<MarketplaceArtifact>;
  abstract installPackage(input: InstallPackageInput): Promise<InstallPackageOutput>;
}

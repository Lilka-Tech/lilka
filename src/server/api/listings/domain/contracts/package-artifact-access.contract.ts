import type { MarketplaceArtifact, PackageArtifactAccessListing } from '../../inbound/dtos/listing.dto';

export abstract class PackageArtifactAccessContract {
  abstract authorize(listing: PackageArtifactAccessListing, userId: string | null): void;
  abstract readArtifact(listing: PackageArtifactAccessListing): MarketplaceArtifact;
}

import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { PackageArtifactAccessContract, type PackageArtifactAccessListing } from '../../../listings/domain/contracts/package-artifact-access.contract';
import { type MarketplaceArtifact, MarketplaceArtifactSchema } from '../../../shared/schemas/marketplace-artifact.schema';

@Injectable()
export class PackageArtifactAccessAdapter extends PackageArtifactAccessContract {
  authorize(listing: PackageArtifactAccessListing, userId: string | null): void {
    if (userId && listing.sellerId === userId) return;
    if (listing.status === 'published' && listing.price === 0) return;
    throw new ForbiddenException('Download entitlement required');
  }

  readArtifact(listing: PackageArtifactAccessListing): MarketplaceArtifact {
    const parseResult = MarketplaceArtifactSchema.safeParse(listing.packageJson);
    if (!parseResult.success) {
      throw new BadRequestException(`Invalid marketplace artifact: ${parseResult.error.message}`);
    }
    if (parseResult.data.type !== listing.type) {
      throw new BadRequestException(`Package type "${parseResult.data.type}" does not match listing type "${listing.type}"`);
    }
    return parseResult.data;
  }
}

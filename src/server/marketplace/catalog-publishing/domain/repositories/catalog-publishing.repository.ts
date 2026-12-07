import { Injectable } from '@nestjs/common';
import { CatalogArtifactStore } from '@/server/shared/marketplace/contracts/catalog-artifact-store.contract';
import type { SaveCatalogArtifactInput } from '../dtos/catalog-publishing.commands';
import type { PublishedCatalogArtifactEntity } from '../entities/published-catalog-artifact.entity';

@Injectable()
export abstract class CatalogPublishingRepository extends CatalogArtifactStore {
  abstract findArtifactById(id: string): Promise<PublishedCatalogArtifactEntity | null>;
  abstract findArtifactByRefAndVersion(ref: string, version: string | null): Promise<PublishedCatalogArtifactEntity | null>;
  abstract saveArtifact(input: SaveCatalogArtifactInput): Promise<PublishedCatalogArtifactEntity>;
  abstract grantEntitlement(ref: string, userId: string, source?: string): Promise<void>;
  abstract hasEntitlement(ref: string, userId: string | null): Promise<boolean>;
}

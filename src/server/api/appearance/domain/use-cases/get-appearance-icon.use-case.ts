import { Injectable } from '@nestjs/common';
import { CatalogArtifactStore } from '@/server/shared/marketplace/contracts/catalog-artifact-store.contract';
import type { MarketplaceAppearanceIconResponse } from '../dtos/marketplace-appearance.dto';
import { MarketplaceAppearanceRepository } from '../repositories/marketplace-appearance.repository';
import { PublishAppearanceIconUseCase } from './publish-appearance-icon.use-case';

@Injectable()
export class GetAppearanceIconUseCase {
  constructor(
    private readonly appearanceRepository: MarketplaceAppearanceRepository,
    private readonly catalogPublishing: CatalogArtifactStore,
    private readonly publishAppearanceIconUseCase: PublishAppearanceIconUseCase,
  ) {}

  async execute(marketplaceId: string): Promise<MarketplaceAppearanceIconResponse> {
    const icon = await this.appearanceRepository.getIconByMarketplaceId(marketplaceId);

    if (!icon.artifactId) {
      return this.publishAppearanceIconUseCase.toResponse(icon);
    }
    const artifact = await this.catalogPublishing.findArtifactById(icon.artifactId);
    if (!artifact?.payload) {
      return this.publishAppearanceIconUseCase.toResponse(icon);
    }
    return this.publishAppearanceIconUseCase.toResponse({
      ...icon,
      definition: (artifact.payload.definition as Record<string, unknown>) ?? icon.definition,
      assets: (artifact.payload.assets as Record<string, string>) ?? icon.assets,
      fallback: (artifact.payload.fallback as Record<string, unknown> | null) ?? icon.fallback,
    });
  }
}

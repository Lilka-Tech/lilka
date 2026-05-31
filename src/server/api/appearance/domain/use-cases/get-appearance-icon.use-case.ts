import { Inject, Injectable } from '@nestjs/common';
import { isAppearanceCatalogPlaceholder } from '@/server/shared/marketplace/appearance-catalog.constants';
import { CatalogArtifactStore } from '@/server/shared/marketplace/contracts/catalog-artifact-store.contract';
import { AppearanceSourceContract } from '../contracts/appearance-source.contract';
import type { MarketplaceAppearanceIconResponse } from '../dtos/marketplace-appearance.dto';
import { MarketplaceAppearanceRepository } from '../repositories/marketplace-appearance.repository';
import { PublishAppearanceIconUseCase } from './publish-appearance-icon.use-case';

@Injectable()
export class GetAppearanceIconUseCase {
  constructor(
    private readonly appearanceRepository: MarketplaceAppearanceRepository,
    private readonly catalogPublishing: CatalogArtifactStore,
    private readonly publishAppearanceIconUseCase: PublishAppearanceIconUseCase,
    @Inject(AppearanceSourceContract) private readonly appearanceSource: AppearanceSourceContract,
  ) {}

  async execute(marketplaceId: string): Promise<MarketplaceAppearanceIconResponse> {
    let icon = await this.appearanceRepository.getIconByMarketplaceId(marketplaceId);

    if (isAppearanceCatalogPlaceholder(icon.definition as Record<string, string>)) {
      const resolved = await this.appearanceSource.resolveIcon(marketplaceId);
      if (resolved) {
        icon = await this.appearanceRepository.saveIcon({
          marketplaceId,
          name: resolved.name,
          description: resolved.description,
          definition: resolved.definition,
          assets: resolved.assets,
          fallback: resolved.fallback,
          publisherId: icon.publisherId,
          status: icon.status,
          publishedAt: icon.publishedAt,
        });
      }
    }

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

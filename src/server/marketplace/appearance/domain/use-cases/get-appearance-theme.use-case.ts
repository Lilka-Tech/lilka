import { Injectable } from '@nestjs/common';
import { CatalogArtifactStore } from '@/server/shared/marketplace/contracts/catalog-artifact-store.contract';
import type { MarketplaceAppearanceThemeResponse } from '../dtos/marketplace-appearance.dto';
import { MarketplaceAppearanceRepository } from '../repositories/marketplace-appearance.repository';
import { PublishAppearanceThemeUseCase } from './publish-appearance-theme.use-case';

@Injectable()
export class GetAppearanceThemeUseCase {
  constructor(
    private readonly appearanceRepository: MarketplaceAppearanceRepository,
    private readonly catalogPublishing: CatalogArtifactStore,
    private readonly publishAppearanceThemeUseCase: PublishAppearanceThemeUseCase,
  ) {}

  async execute(marketplaceId: string): Promise<MarketplaceAppearanceThemeResponse> {
    const theme = await this.appearanceRepository.getThemeByMarketplaceId(marketplaceId);

    if (!theme.artifactId) {
      return this.publishAppearanceThemeUseCase.toResponse(theme);
    }
    const artifact = await this.catalogPublishing.findArtifactById(theme.artifactId);
    if (!artifact?.payload) {
      return this.publishAppearanceThemeUseCase.toResponse(theme);
    }
    return this.publishAppearanceThemeUseCase.toResponse({
      ...theme,
      tokens: (artifact.payload.tokens as Record<string, string>) ?? theme.tokens,
      background: (artifact.payload.background as Record<string, unknown> | null) ?? theme.background,
      ui: (artifact.payload.ui as Record<string, unknown> | null) ?? theme.ui,
      editor: (artifact.payload.editor as Record<string, unknown> | null) ?? theme.editor,
      preview: (artifact.payload.preview as Record<string, unknown> | null) ?? theme.preview,
    });
  }
}

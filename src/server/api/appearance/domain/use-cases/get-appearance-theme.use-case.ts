import { Inject, Injectable } from '@nestjs/common';
import { CatalogArtifactStore } from '@/server/shared/marketplace/contracts/catalog-artifact-store.contract';
import { isAppearanceCatalogPlaceholder } from '@/server/shared/marketplace/appearance-catalog.constants';
import { AppearanceSourceContract } from '../contracts/appearance-source.contract';
import type { MarketplaceAppearanceThemeResponse } from '../dtos/marketplace-appearance.dto';
import { MarketplaceAppearanceRepository } from '../repositories/marketplace-appearance.repository';
import { PublishAppearanceThemeUseCase } from './publish-appearance-theme.use-case';

@Injectable()
export class GetAppearanceThemeUseCase {
  constructor(
    private readonly appearanceRepository: MarketplaceAppearanceRepository,
    private readonly catalogPublishing: CatalogArtifactStore,
    private readonly publishAppearanceThemeUseCase: PublishAppearanceThemeUseCase,
    @Inject(AppearanceSourceContract) private readonly appearanceSource: AppearanceSourceContract,
  ) {}

  async execute(marketplaceId: string): Promise<MarketplaceAppearanceThemeResponse> {
    let theme = await this.appearanceRepository.getThemeByMarketplaceId(marketplaceId);

    if (isAppearanceCatalogPlaceholder(theme.tokens)) {
      const resolved = await this.appearanceSource.resolveTheme(marketplaceId);
      if (resolved) {
        theme = await this.appearanceRepository.saveTheme({
          marketplaceId,
          name: resolved.name,
          description: resolved.description,
          tokens: resolved.tokens,
          background: null,
          ui: null,
          editor: resolved.editor,
          preview: resolved.preview,
          publisherId: theme.publisherId,
          status: theme.status,
          publishedAt: theme.publishedAt,
        });
      }
    }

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

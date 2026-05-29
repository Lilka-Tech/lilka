import { Injectable } from '@nestjs/common';
import type { MarketplaceAppearanceThemePayload, MarketplaceAppearanceThemeResponse } from '../dtos/marketplace-appearance.dto';
import { MarketplaceAppearanceRepository } from '../repositories/marketplace-appearance.repository';

@Injectable()
export class PublishAppearanceThemeUseCase {
  constructor(private readonly appearanceRepository: MarketplaceAppearanceRepository) {}

  async execute(payload: MarketplaceAppearanceThemePayload): Promise<MarketplaceAppearanceThemeResponse> {
    return this.toResponse(await this.appearanceRepository.saveTheme(payload));
  }

  toResponse(theme: {
    id: string;
    marketplaceId: string;
    name: string;
    description: string | null;
    tokens: Record<string, string>;
    background: Record<string, unknown> | null;
    ui: Record<string, unknown> | null;
    editor: Record<string, unknown> | null;
    preview: Record<string, unknown> | null;
  }): MarketplaceAppearanceThemeResponse {
    return {
      id: theme.id,
      marketplaceId: theme.marketplaceId,
      name: theme.name,
      description: theme.description,
      tokens: theme.tokens,
      background: theme.background,
      ui: theme.ui,
      editor: theme.editor,
      preview: theme.preview,
    };
  }
}

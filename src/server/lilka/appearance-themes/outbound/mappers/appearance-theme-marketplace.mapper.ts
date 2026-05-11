import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { AppearanceThemeEntity } from '../../domain/entities/appearance-theme.entity';
import type { MarketplaceAppearanceThemePayload, MarketplaceAppearanceThemePublishPayload } from '../types/marketplace-appearance-theme.type';

@Injectable()
export class AppearanceThemeMarketplaceMapper {
  toTheme(payload: MarketplaceAppearanceThemePayload): AppearanceThemeEntity {
    const marketplaceId = payload.marketplaceId ?? payload.id;

    if (!marketplaceId) throw new InternalServerErrorException('Marketplace appearance theme payload is missing marketplaceId');

    const theme = new AppearanceThemeEntity();

    theme.id = payload.id ?? marketplaceId;
    theme.marketplaceId = marketplaceId;
    theme.name = payload.name;
    theme.description = payload.description ?? null;
    theme.tokens = payload.tokens;
    theme.background = payload.background ?? null;
    theme.ui = payload.ui ?? null;
    theme.editor = payload.editor ?? null;
    theme.preview = payload.preview ?? null;
    theme.isActive = false;
    return theme;
  }

  toPublishPayload(theme: AppearanceThemeEntity): MarketplaceAppearanceThemePublishPayload {
    return {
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

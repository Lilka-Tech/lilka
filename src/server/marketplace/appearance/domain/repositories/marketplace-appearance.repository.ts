import { randomUUID } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import type { MarketplaceAppearanceIconPayload, MarketplaceAppearanceThemePayload } from '../dtos/marketplace-appearance.dto';
import type { MarketplaceAppearanceIconEntity } from '../entities/marketplace-appearance-icon.entity';
import type { MarketplaceAppearanceThemeEntity } from '../entities/marketplace-appearance-theme.entity';

@Injectable()
export abstract class MarketplaceAppearanceRepository {
  abstract findThemeByMarketplaceId(marketplaceId: string): Promise<MarketplaceAppearanceThemeEntity | null>;
  abstract saveTheme(payload: MarketplaceAppearanceThemePayload): Promise<MarketplaceAppearanceThemeEntity>;
  abstract listThemes(query: string, limit: number): Promise<MarketplaceAppearanceThemeEntity[]>;
  abstract findIconByMarketplaceId(marketplaceId: string): Promise<MarketplaceAppearanceIconEntity | null>;
  abstract saveIcon(payload: MarketplaceAppearanceIconPayload): Promise<MarketplaceAppearanceIconEntity>;
  abstract listIcons(query: string, limit: number): Promise<MarketplaceAppearanceIconEntity[]>;

  async getThemeByMarketplaceId(marketplaceId: string): Promise<MarketplaceAppearanceThemeEntity> {
    const theme = await this.findThemeByMarketplaceId(marketplaceId);
    if (!theme) throw new NotFoundException(`Appearance theme ${marketplaceId} not found`);
    return theme;
  }

  async getIconByMarketplaceId(marketplaceId: string): Promise<MarketplaceAppearanceIconEntity> {
    const icon = await this.findIconByMarketplaceId(marketplaceId);
    if (!icon) throw new NotFoundException(`Appearance icon ${marketplaceId} not found`);
    return icon;
  }

  resolveMarketplaceId(marketplaceId?: string | null): string {
    return marketplaceId ?? randomUUID();
  }
}

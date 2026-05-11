import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { AppearanceIconEntity } from '../../domain/entities/appearance-icon.entity';
import type { MarketplaceAppearanceIconPayload, MarketplaceAppearanceIconPublishPayload } from '../types/marketplace-appearance-icon.type';

@Injectable()
export class AppearanceIconMarketplaceMapper {
  toIcon(payload: MarketplaceAppearanceIconPayload): AppearanceIconEntity {
    const marketplaceId = payload.marketplaceId ?? payload.id;

    if (!marketplaceId) throw new InternalServerErrorException('Marketplace appearance icon payload is missing marketplaceId');

    const icon = new AppearanceIconEntity();

    icon.id = payload.id ?? marketplaceId;
    icon.marketplaceId = marketplaceId;
    icon.name = payload.name;
    icon.description = payload.description ?? null;
    icon.definition = payload.definition;
    icon.assets = payload.assets;
    icon.fallback = payload.fallback ?? null;
    icon.isActive = false;

    return icon;
  }

  toPublishPayload(icon: AppearanceIconEntity): MarketplaceAppearanceIconPublishPayload {
    if (!icon.marketplaceId) throw new InternalServerErrorException('Appearance icon is missing marketplaceId');

    return {
      marketplaceId: icon.marketplaceId,
      name: icon.name,
      description: icon.description,
      definition: icon.definition,
      assets: icon.assets,
      fallback: icon.fallback,
    };
  }
}

import { Injectable } from '@nestjs/common';
import type { MarketplaceAppearanceIconPayload, MarketplaceAppearanceIconResponse } from '../dtos/marketplace-appearance.dto';
import { MarketplaceAppearanceRepository } from '../repositories/marketplace-appearance.repository';

@Injectable()
export class PublishAppearanceIconUseCase {
  constructor(private readonly appearanceRepository: MarketplaceAppearanceRepository) {}

  async execute(payload: MarketplaceAppearanceIconPayload): Promise<MarketplaceAppearanceIconResponse> {
    return this.toResponse(await this.appearanceRepository.saveIcon(payload));
  }

  toResponse(icon: {
    id: string;
    marketplaceId: string;
    name: string;
    description: string | null;
    definition: Record<string, unknown>;
    assets: Record<string, string>;
    fallback: Record<string, unknown> | null;
  }): MarketplaceAppearanceIconResponse {
    return {
      id: icon.id,
      marketplaceId: icon.marketplaceId,
      name: icon.name,
      description: icon.description,
      definition: icon.definition,
      assets: icon.assets,
      fallback: icon.fallback,
    };
  }
}

import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { CatalogArtifactStore } from '@/server/shared/marketplace/contracts/catalog-artifact-store.contract';
import type { MarketplaceAppearanceIconPayload, MarketplaceAppearanceIconResponse } from '../dtos/marketplace-appearance.dto';
import { MarketplaceAppearanceRepository } from '../repositories/marketplace-appearance.repository';

@Injectable()
export class PublishAppearanceIconUseCase {
  constructor(
    private readonly appearanceRepository: MarketplaceAppearanceRepository,
    private readonly catalogPublishing: CatalogArtifactStore,
  ) {}

  async execute(payload: MarketplaceAppearanceIconPayload): Promise<MarketplaceAppearanceIconResponse> {
    const marketplaceId = this.appearanceRepository.resolveMarketplaceId(payload.marketplaceId);
    const ref = marketplaceId;
    const existing = await this.appearanceRepository.findIconByMarketplaceId(marketplaceId);
    const artifactPayload = {
      definition: payload.definition,
      assets: payload.assets,
      fallback: payload.fallback ?? null,
    };
    const artifact = await this.catalogPublishing.saveArtifact({
      ref,
      kind: 'appearance-icon',
      version: randomUUID(),
      publisherId: existing?.publisherId ?? 'system',
      payload: artifactPayload,
    });
    const icon = await this.appearanceRepository.saveIcon({
      ...payload,
      marketplaceId,
      artifactId: artifact.id,
    });
    if (existing?.publisherId) {
      await this.catalogPublishing.grantEntitlement(ref, existing.publisherId, 'owner');
    }
    return this.toResponse(icon);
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

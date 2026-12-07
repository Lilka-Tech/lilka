import { createHash } from 'node:crypto';
import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { CatalogArtifactStore } from '@/server/shared/marketplace/contracts/catalog-artifact-store.contract';
import { resolvePublicationVersion } from '@/server/shared/marketplace/policies/publication-version.policy';
import type { MarketplaceAppearanceIconPayload, MarketplaceAppearanceIconResponse } from '../dtos/marketplace-appearance.dto';
import { MarketplaceAppearanceRepository } from '../repositories/marketplace-appearance.repository';

@Injectable()
export class PublishAppearanceIconUseCase {
  constructor(
    private readonly appearanceRepository: MarketplaceAppearanceRepository,
    private readonly catalogPublishing: CatalogArtifactStore,
  ) {}

  async execute(payload: MarketplaceAppearanceIconPayload, publisherId: string): Promise<MarketplaceAppearanceIconResponse> {
    if (!publisherId) throw new ForbiddenException('Authenticated publisher required');
    const version = resolvePublicationVersion(payload.version);
    if (!version) throw new BadRequestException('Publication version is required');
    const slug =
      payload.name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || createHash('sha256').update(payload.name).digest('hex').slice(0, 16);
    const marketplaceId = this.appearanceRepository.resolveMarketplaceId(payload.marketplaceId ?? `lilka-icon:${publisherId}/${slug}`);
    const ref = marketplaceId;
    const existing = await this.appearanceRepository.findIconByMarketplaceId(marketplaceId);
    if (existing && existing.publisherId !== publisherId) throw new ForbiddenException('Only the publisher can update this artifact');
    const artifactPayload = {
      version,
      definition: payload.definition,
      assets: payload.assets,
      fallback: payload.fallback ?? null,
    };
    const artifact = await this.catalogPublishing.saveArtifact({
      ref,
      kind: 'appearance-icon',
      version,
      publisherId,
      payload: artifactPayload,
    });
    const icon = await this.appearanceRepository.saveIcon({
      ...payload,
      marketplaceId,
      version,
      publisherId,
      status: 'published',
      publishedAt: new Date(),
      artifactId: artifact.id,
    });
    await this.catalogPublishing.grantEntitlement(ref, publisherId, 'owner');
    return this.toResponse(icon);
  }

  toResponse(icon: {
    id: string;
    marketplaceId: string;
    version?: string | null;
    name: string;
    description: string | null;
    definition: Record<string, unknown>;
    assets: Record<string, string>;
    fallback: Record<string, unknown> | null;
  }): MarketplaceAppearanceIconResponse {
    return {
      id: icon.id,
      marketplaceId: icon.marketplaceId,
      version: icon.version ?? null,
      name: icon.name,
      description: icon.description,
      definition: icon.definition,
      assets: icon.assets,
      fallback: icon.fallback,
    };
  }
}

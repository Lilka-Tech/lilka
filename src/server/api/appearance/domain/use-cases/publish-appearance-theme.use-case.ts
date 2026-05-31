import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { CatalogArtifactStore } from '@/server/shared/marketplace/contracts/catalog-artifact-store.contract';
import type { MarketplaceAppearanceThemePayload, MarketplaceAppearanceThemeResponse } from '../dtos/marketplace-appearance.dto';
import { MarketplaceAppearanceRepository } from '../repositories/marketplace-appearance.repository';

@Injectable()
export class PublishAppearanceThemeUseCase {
  constructor(
    private readonly appearanceRepository: MarketplaceAppearanceRepository,
    private readonly catalogPublishing: CatalogArtifactStore,
  ) {}

  async execute(payload: MarketplaceAppearanceThemePayload): Promise<MarketplaceAppearanceThemeResponse> {
    const marketplaceId = this.appearanceRepository.resolveMarketplaceId(payload.marketplaceId);
    const ref = marketplaceId;
    const existing = await this.appearanceRepository.findThemeByMarketplaceId(marketplaceId);
    const artifactPayload = {
      tokens: payload.tokens,
      background: payload.background ?? null,
      ui: payload.ui ?? null,
      editor: payload.editor ?? null,
      preview: payload.preview ?? null,
    };
    const artifact = await this.catalogPublishing.saveArtifact({
      ref,
      kind: 'appearance-theme',
      version: randomUUID(),
      publisherId: existing?.publisherId ?? 'system',
      payload: artifactPayload,
    });
    const theme = await this.appearanceRepository.saveTheme({
      ...payload,
      marketplaceId,
      artifactId: artifact.id,
    });
    if (existing?.publisherId) {
      await this.catalogPublishing.grantEntitlement(ref, existing.publisherId, 'owner');
    }
    return this.toResponse(theme);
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

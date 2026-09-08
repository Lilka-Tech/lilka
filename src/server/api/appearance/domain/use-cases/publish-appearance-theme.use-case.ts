import { createHash } from 'node:crypto';
import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { CatalogArtifactStore } from '@/server/shared/marketplace/contracts/catalog-artifact-store.contract';
import { resolvePublicationVersion } from '@/server/shared/marketplace/policies/publication-version.policy';
import type { MarketplaceAppearanceThemePayload, MarketplaceAppearanceThemeResponse } from '../dtos/marketplace-appearance.dto';
import { MarketplaceAppearanceRepository } from '../repositories/marketplace-appearance.repository';

@Injectable()
export class PublishAppearanceThemeUseCase {
  constructor(
    private readonly appearanceRepository: MarketplaceAppearanceRepository,
    private readonly catalogPublishing: CatalogArtifactStore,
  ) {}

  async execute(payload: MarketplaceAppearanceThemePayload, publisherId: string): Promise<MarketplaceAppearanceThemeResponse> {
    if (!publisherId) throw new ForbiddenException('Authenticated publisher required');
    const version = resolvePublicationVersion(payload.version);
    if (!version) throw new BadRequestException('Publication version is required');
    const slug =
      payload.name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || createHash('sha256').update(payload.name).digest('hex').slice(0, 16);
    const marketplaceId = this.appearanceRepository.resolveMarketplaceId(payload.marketplaceId ?? `lilka-theme:${publisherId}/${slug}`);
    const ref = marketplaceId;
    const existing = await this.appearanceRepository.findThemeByMarketplaceId(marketplaceId);
    if (existing && existing.publisherId !== publisherId) throw new ForbiddenException('Only the publisher can update this artifact');
    const artifactPayload = {
      version,
      tokens: payload.tokens,
      background: payload.background ?? null,
      ui: payload.ui ?? null,
      editor: payload.editor ?? null,
      preview: payload.preview ?? null,
    };
    const artifact = await this.catalogPublishing.saveArtifact({
      ref,
      kind: 'appearance-theme',
      version,
      publisherId,
      payload: artifactPayload,
    });
    const theme = await this.appearanceRepository.saveTheme({
      ...payload,
      marketplaceId,
      version,
      publisherId,
      status: 'published',
      publishedAt: new Date(),
      artifactId: artifact.id,
    });
    await this.catalogPublishing.grantEntitlement(ref, publisherId, 'owner');
    return this.toResponse(theme);
  }

  toResponse(theme: {
    id: string;
    marketplaceId: string;
    version?: string | null;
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
      version: theme.version ?? null,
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

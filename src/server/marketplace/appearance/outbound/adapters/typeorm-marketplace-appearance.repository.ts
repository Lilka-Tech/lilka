import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, Repository } from 'typeorm';
import type { MarketplaceAppearanceIconPayload, MarketplaceAppearanceThemePayload } from '../../domain/dtos/marketplace-appearance.dto';
import { MarketplaceAppearanceIconEntity } from '../../domain/entities/marketplace-appearance-icon.entity';
import { MarketplaceAppearanceThemeEntity } from '../../domain/entities/marketplace-appearance-theme.entity';
import { MarketplaceAppearanceRepository } from '../../domain/repositories/marketplace-appearance.repository';

@Injectable()
export class TypeOrmMarketplaceAppearanceRepository extends MarketplaceAppearanceRepository {
  constructor(
    @InjectRepository(MarketplaceAppearanceThemeEntity)
    private readonly themeRepository: Repository<MarketplaceAppearanceThemeEntity>,
    @InjectRepository(MarketplaceAppearanceIconEntity)
    private readonly iconRepository: Repository<MarketplaceAppearanceIconEntity>,
  ) {
    super();
  }

  findThemeByMarketplaceId(marketplaceId: string): Promise<MarketplaceAppearanceThemeEntity | null> {
    return this.themeRepository.findOne({ where: { marketplaceId } });
  }

  async saveTheme(payload: MarketplaceAppearanceThemePayload): Promise<MarketplaceAppearanceThemeEntity> {
    const marketplaceId = this.resolveMarketplaceId(payload.marketplaceId);
    const existing = await this.findThemeByMarketplaceId(marketplaceId);

    return this.themeRepository.save({
      ...existing,
      marketplaceId,
      name: payload.name,
      version: payload.version ?? existing?.version ?? null,
      description: payload.description ?? null,
      tokens: payload.tokens,
      background: payload.background ?? null,
      ui: payload.ui ?? null,
      editor: payload.editor ?? null,
      preview: payload.preview ?? null,
      artifactId: payload.artifactId ?? existing?.artifactId ?? null,
      publisherId: payload.publisherId ?? existing?.publisherId ?? null,
      status: payload.status ?? existing?.status ?? 'published',
      publishedAt: payload.publishedAt ?? existing?.publishedAt ?? null,
    });
  }

  listThemes(query: string, limit: number): Promise<MarketplaceAppearanceThemeEntity[]> {
    const order = { downloadCount: 'DESC', publishedAt: 'DESC', createdAt: 'DESC', id: 'ASC' } as const;
    if (!query.trim()) {
      return this.themeRepository.find({ where: { status: 'published' }, order, take: limit });
    }
    return this.themeRepository.find({
      where: [
        { name: ILike(`%${query}%`), status: 'published' },
        { description: ILike(`%${query}%`), status: 'published' },
      ],
      order,
      take: limit,
    });
  }

  findIconByMarketplaceId(marketplaceId: string): Promise<MarketplaceAppearanceIconEntity | null> {
    return this.iconRepository.findOne({ where: { marketplaceId } });
  }

  async saveIcon(payload: MarketplaceAppearanceIconPayload): Promise<MarketplaceAppearanceIconEntity> {
    const marketplaceId = this.resolveMarketplaceId(payload.marketplaceId);
    const existing = await this.findIconByMarketplaceId(marketplaceId);

    return this.iconRepository.save({
      ...existing,
      marketplaceId,
      name: payload.name,
      version: payload.version ?? existing?.version ?? null,
      description: payload.description ?? null,
      definition: payload.definition,
      assets: payload.assets,
      fallback: payload.fallback ?? null,
      artifactId: payload.artifactId ?? existing?.artifactId ?? null,
      publisherId: payload.publisherId ?? existing?.publisherId ?? null,
      status: payload.status ?? existing?.status ?? 'published',
      publishedAt: payload.publishedAt ?? existing?.publishedAt ?? null,
    });
  }

  listIcons(query: string, limit: number): Promise<MarketplaceAppearanceIconEntity[]> {
    const order = { downloadCount: 'DESC', publishedAt: 'DESC', createdAt: 'DESC', id: 'ASC' } as const;
    if (!query.trim()) {
      return this.iconRepository.find({ where: { status: 'published' }, order, take: limit });
    }
    return this.iconRepository.find({
      where: [
        { name: ILike(`%${query}%`), status: 'published' },
        { description: ILike(`%${query}%`), status: 'published' },
      ],
      order,
      take: limit,
    });
  }
}

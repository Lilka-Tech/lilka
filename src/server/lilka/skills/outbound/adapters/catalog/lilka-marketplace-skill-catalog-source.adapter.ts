import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { PinoLogger } from 'nestjs-pino';
import { MarketplaceContract } from '@/server/lilka/marketplace-proxy/domain/contracts/marketplace.contract';
import type { SkillCatalogSearchOptions, SkillCatalogSourceContract } from '../../../domain/contracts/skill-catalog-source.contract';
import type { SkillCatalogResult } from '../../../domain/dtos/skill-catalog.dto';
import { SkillCatalogRefService } from '../../../domain/services/skill-catalog-ref.service';

@Injectable()
export class LilkaMarketplaceSkillCatalogSourceAdapter implements SkillCatalogSourceContract {
  readonly source = 'lilka-marketplace' as const;

  constructor(
    private readonly moduleRef: ModuleRef,
    private readonly logger: PinoLogger,
  ) {}

  async search(options: SkillCatalogSearchOptions): Promise<SkillCatalogResult[]> {
    try {
      const marketplace = this.getMarketplace();
      if (!marketplace) return [];
      const result = await marketplace.searchListings({
        query: options.query,
        type: 'skill',
        limit: options.limit,
      });
      return result.listings.map((listing) => ({
        ref: SkillCatalogRefService.build(this.source, listing.id),
        name: listing.title,
        description: listing.description,
        source: this.source,
        installed: false,
        usageCount: listing.downloadCount,
      }));
    } catch (error) {
      this.logger.warn(`Lilka marketplace skill catalog search failed: ${error instanceof Error ? error.message : String(error)}`);
      return [];
    }
  }

  async install(ref: string): Promise<{ skillId: string | null }> {
    const parsed = SkillCatalogRefService.parse(ref);
    const marketplace = this.getMarketplace();
    if (!marketplace) throw new Error('Marketplace is not available');
    const result = await marketplace.installPackage({ listingId: parsed.id });
    return { skillId: result.createdIds.skills?.[0] ?? null };
  }

  private getMarketplace(): MarketplaceContract | null {
    try {
      return this.moduleRef.get(MarketplaceContract, { strict: false });
    } catch {
      return null;
    }
  }
}

import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { MarketplaceAppearanceIconEntity } from '../entities/marketplace-appearance-icon.entity';
import type { MarketplaceAppearanceThemeEntity } from '../entities/marketplace-appearance-theme.entity';
import { MarketplaceAppearanceRepository } from '../repositories/marketplace-appearance.repository';

export type AppearanceCatalogListing = {
  id: string;
  marketplaceId: string;
  version?: string | null;
  name: string;
  description: string;
  publisherId: string | null;
  source: string;
  price: number;
  currency: string;
  status: string;
  tags: string[];
  downloadCount: number;
  publishedAt: string | null;
};

@Injectable()
export class BrowseAppearanceCatalogUseCase {
  constructor(
    @InjectPinoLogger(BrowseAppearanceCatalogUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: MarketplaceAppearanceRepository,
  ) {}

  async browseThemes(query: string, limit: number): Promise<AppearanceCatalogListing[]> {
    this.logger.info(`Browsing catalog themes query="${query}" limit=${limit}`);
    const local = await this.repository.listThemes(query, limit);
    const listings = local.map(toThemeListing).filter((listing) => !looksLikeIconOnlyListing(listing));

    return filterListingsByQuery(dedupeListings(listings), query).slice(0, limit);
  }

  async browseIcons(query: string, limit: number): Promise<AppearanceCatalogListing[]> {
    this.logger.info(`Browsing catalog icons query="${query}" limit=${limit}`);
    const local = await this.repository.listIcons(query, limit);
    const listings = local.map(toIconListing);

    return filterListingsByQuery(dedupeListings(listings), query).slice(0, limit);
  }
}

function filterListingsByQuery(listings: AppearanceCatalogListing[], query: string): AppearanceCatalogListing[] {
  const trimmed = query.trim().toLowerCase();
  if (trimmed.length < 2) return listings;
  return listings.filter((listing) => {
    const haystack = `${listing.name} ${listing.description} ${listing.marketplaceId}`.toLowerCase();
    return haystack.includes(trimmed);
  });
}

function looksLikeIconOnlyListing(listing: AppearanceCatalogListing): boolean {
  const haystack = `${listing.name} ${listing.description} ${listing.marketplaceId} ${listing.tags.join(' ')}`.toLowerCase();
  return haystack.includes('icon theme') || haystack.includes('file icon') || (haystack.includes(' icons') && !haystack.includes('color theme'));
}

function dedupeListings(listings: AppearanceCatalogListing[]): AppearanceCatalogListing[] {
  const seen = new Set<string>();
  return listings.filter((listing) => {
    if (seen.has(listing.marketplaceId)) return false;
    seen.add(listing.marketplaceId);
    return true;
  });
}

function toThemeListing(theme: MarketplaceAppearanceThemeEntity): AppearanceCatalogListing {
  return normalizeListing(theme, theme.publisherId ?? 'lilka');
}

function toIconListing(icon: MarketplaceAppearanceIconEntity): AppearanceCatalogListing {
  return normalizeListing(icon, icon.publisherId ?? 'lilka');
}

function normalizeListing(entry: MarketplaceAppearanceThemeEntity | MarketplaceAppearanceIconEntity, source: string): AppearanceCatalogListing {
  return {
    id: entry.id,
    marketplaceId: entry.marketplaceId,
    version: entry.version ?? null,
    name: entry.name,
    description: entry.description ?? '',
    publisherId: entry.publisherId,
    source,
    price: entry.price ?? 0,
    currency: entry.currency ?? 'USD',
    status: entry.status ?? 'published',
    tags: Array.isArray(entry.tags) ? entry.tags.filter((tag): tag is string => typeof tag === 'string') : [],
    downloadCount: entry.downloadCount ?? 0,
    publishedAt: serializeDate(entry.publishedAt),
  };
}

function serializeDate(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
}

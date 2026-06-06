import { Inject, Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { MARKETPLACE_PUBLISHER_OPENVSX, SEED_ICON_QUERIES, SEED_THEME_QUERIES } from '@/server/shared/marketplace/marketplace-seed.constants';
import { AppearanceSourceContract, type AppearanceSourceIconResult, type AppearanceSourceThemeResult } from '../contracts/appearance-source.contract';
import type { MarketplaceAppearanceIconEntity } from '../entities/marketplace-appearance-icon.entity';
import type { MarketplaceAppearanceThemeEntity } from '../entities/marketplace-appearance-theme.entity';
import { MarketplaceAppearanceRepository } from '../repositories/marketplace-appearance.repository';

export type AppearanceCatalogListing = {
  id: string;
  marketplaceId: string;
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

const DEFAULT_THEME_LIVE_QUERY = SEED_THEME_QUERIES[1];
const DEFAULT_ICON_LIVE_QUERY = SEED_ICON_QUERIES[0];

@Injectable()
export class BrowseAppearanceCatalogUseCase {
  constructor(
    @InjectPinoLogger(BrowseAppearanceCatalogUseCase.name)
    private readonly logger: PinoLogger,
    private readonly repository: MarketplaceAppearanceRepository,
    @Inject(AppearanceSourceContract) private readonly appearanceSource: AppearanceSourceContract,
  ) {}

  async browseThemes(query: string, limit: number): Promise<AppearanceCatalogListing[]> {
    this.logger.info(`Browsing catalog themes query="${query}" limit=${limit}`);
    const local = await this.repository.listThemes(query, limit);
    const listings = local.map(toThemeListing).filter((listing) => !looksLikeIconOnlyListing(listing));

    const live = await this.fetchLiveThemes(query, limit);
    return filterListingsByQuery(dedupeListings([...listings, ...live.filter((listing) => !looksLikeIconOnlyListing(listing))]), query).slice(0, limit);
  }

  async browseIcons(query: string, limit: number): Promise<AppearanceCatalogListing[]> {
    this.logger.info(`Browsing catalog icons query="${query}" limit=${limit}`);
    const local = await this.repository.listIcons(query, limit);
    const listings = local.map(toIconListing);

    const live = await this.fetchLiveIcons(query, limit);
    return filterListingsByQuery(dedupeListings([...listings, ...live]), query).slice(0, limit);
  }

  private async fetchLiveThemes(query: string, limit: number): Promise<AppearanceCatalogListing[]> {
    if (limit <= 0) return [];

    const liveQuery = resolveLiveQuery(query, DEFAULT_THEME_LIVE_QUERY);
    const results = await this.appearanceSource.listThemes(liveQuery, limit);
    const listings: AppearanceCatalogListing[] = [];

    for (const theme of results) {
      const listing = await this.persistTheme(theme);
      if (listing) listings.push(listing);
    }

    return listings;
  }

  private async fetchLiveIcons(query: string, limit: number): Promise<AppearanceCatalogListing[]> {
    if (limit <= 0) return [];

    const liveQuery = resolveLiveQuery(query, DEFAULT_ICON_LIVE_QUERY);
    const results = await this.appearanceSource.listIcons(liveQuery, limit);
    const listings: AppearanceCatalogListing[] = [];

    for (const icon of results) {
      const listing = await this.persistIcon(icon);
      if (listing) listings.push(listing);
    }

    return listings;
  }

  private async persistTheme(theme: AppearanceSourceThemeResult): Promise<AppearanceCatalogListing | null> {
    try {
      const existing = await this.repository.findThemeByMarketplaceId(theme.ref);
      if (existing) return toThemeListing(existing);

      const saved = await this.repository.saveTheme({
        marketplaceId: theme.ref,
        name: theme.name,
        description: theme.description,
        tokens: theme.tokens,
        background: null,
        ui: null,
        editor: theme.editor,
        preview: theme.preview,
        publisherId: MARKETPLACE_PUBLISHER_OPENVSX,
        status: 'published',
        publishedAt: new Date(),
      });
      return toThemeListing(saved);
    } catch (err) {
      this.logger.warn(`Skipped live theme "${theme.ref}": ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }

  private async persistIcon(icon: AppearanceSourceIconResult): Promise<AppearanceCatalogListing | null> {
    try {
      const existing = await this.repository.findIconByMarketplaceId(icon.ref);
      if (existing) return toIconListing(existing);

      const saved = await this.repository.saveIcon({
        marketplaceId: icon.ref,
        name: icon.name,
        description: icon.description,
        definition: icon.definition,
        assets: icon.assets,
        fallback: icon.fallback,
        publisherId: MARKETPLACE_PUBLISHER_OPENVSX,
        status: 'published',
        publishedAt: new Date(),
      });
      return toIconListing(saved);
    } catch (err) {
      this.logger.warn(`Skipped live icon "${icon.ref}": ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }
}

function resolveLiveQuery(query: string, fallback: string): string {
  const trimmed = query.trim();
  if (trimmed.length >= 2) return trimmed;
  return fallback;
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
  return normalizeListing(theme, theme.publisherId ?? MARKETPLACE_PUBLISHER_OPENVSX);
}

function toIconListing(icon: MarketplaceAppearanceIconEntity): AppearanceCatalogListing {
  return normalizeListing(icon, icon.publisherId ?? MARKETPLACE_PUBLISHER_OPENVSX);
}

function normalizeListing(entry: MarketplaceAppearanceThemeEntity | MarketplaceAppearanceIconEntity, source: string): AppearanceCatalogListing {
  return {
    id: entry.id,
    marketplaceId: entry.marketplaceId,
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

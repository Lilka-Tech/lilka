export type ListingType = 'agent' | 'agency' | 'skill' | 'plugin' | 'theme' | 'iconTheme' | 'tool' | 'toolPack';

export interface ListingSummary {
  id: string;
  sellerId: string | null;
  sellerName: string | null;
  sellerAvatarUrl: string | null;
  type: ListingType;
  title: string;
  description: string;
  tags: string[];
  price: number;
  currency: string;
  status: string;
  downloadCount: number;
  createdAt: string;
  publishedAt: string | null;
}

export type MarketFilterId = 'all' | 'agent' | 'agency' | 'skill' | 'theme' | 'iconTheme' | 'tool' | 'toolPack';
export type MarketSortId = 'recent' | 'trending' | 'famous';

export type MarketItem = ListingSummary & {
  appearanceExtensionId?: string;
  appearanceThemeId?: string;
  appearanceIconThemeId?: string;
  appearanceMarketplaceId?: string;
  agencyCatalogId?: string;
  marketplaceCatalogId?: string;
  marketplaceCatalogVersion?: string;
  paidListingVersionId?: string;
  paidDigest?: string;
  skillCatalogRef?: string;
  sourceLabel?: string;
  installed?: boolean;
  installable?: boolean;
  active?: boolean;
  installUnavailableReason?: string;
};

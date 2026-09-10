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

export type MarketFilterId = 'all' | ListingType;
export type MarketSortId = 'recent' | 'trending' | 'famous';

export type MarketItem = ListingSummary & {
  apiCatalogRef?: string;
  appearanceExtensionId?: string;
  appearanceThemeId?: string;
  themePreviewTokens?: Record<string, string>;
  appearanceIconThemeId?: string;
  appearanceMarketplaceId?: string;
  agencyCatalogId?: string;
  marketplaceCatalogId?: string;
  marketplaceCatalogVersion?: string;
  paidListingVersionId?: string;
  paidDigest?: string;
  artifactRef?: string;
  skillCatalogRef?: string;
  sourceLabel?: string;
  installed?: boolean;
  installable?: boolean;
  active?: boolean;
  installUnavailableReason?: string;
  versionChangeAvailable?: boolean;
  detail?: {
    version: string;
    digest: string;
    licenseCode: string;
    permissions: Record<string, unknown>;
    support: Record<string, unknown>;
    availableVersions: string[];
  };
  removalTarget?:
    | { kind: 'tool'; projectId: string; ref: string }
    | { kind: 'toolPack'; projectId: string; ref: string }
    | { kind: 'plugin'; pluginId: string }
    | { kind: 'theme'; id: string; marketplaceId: string }
    | { kind: 'iconTheme'; id: string; marketplaceId: string };
};

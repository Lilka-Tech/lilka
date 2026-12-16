export type ListingType = 'agent' | 'agency' | 'skill' | 'plugin' | 'theme' | 'iconTheme' | 'tool' | 'toolPack' | 'hook';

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

export type OfficialToolPreview = {
  name: string;
  slug: string;
  description: string;
  readOnly?: boolean;
};

export type OfficialHookPreview = {
  slug: string;
  name: string;
  event: string;
  description: string;
  enabled?: boolean;
};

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
  officialPackSlug?: string;
  isDefaultPack?: boolean;
  officialTools?: OfficialToolPreview[];
  officialHookPackSlug?: string;
  officialHooks?: OfficialHookPreview[];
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
    | { kind: 'officialToolPack'; packSlug: string; scope: 'user' | 'project'; projectId?: string | null }
    | { kind: 'officialHookPack'; packSlug: string; scope: 'user' | 'project'; projectId?: string | null }
    | { kind: 'tool'; projectId: string | null; ref: string }
    | { kind: 'toolPack'; projectId: string | null; ref: string }
    | { kind: 'plugin'; pluginId: string }
    | { kind: 'theme'; id: string; marketplaceId: string }
    | { kind: 'iconTheme'; id: string; marketplaceId: string };
};

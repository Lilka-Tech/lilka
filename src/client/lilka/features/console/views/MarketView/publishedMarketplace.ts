import { t as uiText } from '@/client/lilka/i18n';
import { marketplaceArtifactKey } from './marketView.mappers';
import type { MarketItem } from './types';

type PublishedType = 'skill' | 'theme' | 'iconTheme';
type PublishedEntry = {
  name: string;
  description: string;
  version?: string | null;
  publisherId: string | null;
  status: string;
  downloadCount: number;
  tags?: string[];
  price?: number;
  currency?: string;
  publishedAt?: string | null;
  ref?: string;
  marketplaceId?: string;
};
type LocalState = {
  installedArtifacts?: Set<string>;
  activeThemeMarketplaceId: string | null;
  activeIconMarketplaceId: string | null;
  themePreviewTokens?: Map<string, Record<string, string>>;
};

export function toPublishedMarketplaceItems(type: PublishedType, entries: PublishedEntry[], local: LocalState): MarketItem[] {
  return entries
    .filter((entry) => entry.status === 'published' && (entry.price ?? 0) === 0)
    .map((entry) => {
      const ref = type === 'skill' ? entry.ref! : entry.marketplaceId!;
      const catalogId = `published:${type}:${ref}`;
      const version = entry.version ?? '';
      const installed = local.installedArtifacts?.has(marketplaceArtifactKey('public', catalogId, version)) ?? false;
      return {
        id: catalogId,
        apiCatalogRef: ref,
        sellerId: entry.publisherId,
        sellerName: uiText('components.publisher.c82d31'),
        sellerAvatarUrl: null,
        type,
        title: entry.name,
        description: entry.description,
        tags: entry.tags ?? [],
        price: 0,
        currency: entry.currency ?? 'USD',
        status: entry.status,
        downloadCount: entry.downloadCount,
        createdAt: entry.publishedAt ?? new Date(0).toISOString(),
        publishedAt: entry.publishedAt ?? null,
        marketplaceCatalogId: catalogId,
        marketplaceCatalogVersion: version,
        sourceLabel: uiText('components.published.on.lilka.cc6e14'),
        installed,
        installable: Boolean(version),
        installUnavailableReason: version ? undefined : uiText('console.this.item.has.no.publishable.version.2feef6'),
        versionChangeAvailable: [...(local.installedArtifacts ?? [])].some(
          (key) => key.startsWith(`public:${catalogId}@`) && key !== marketplaceArtifactKey('public', catalogId, version),
        ),
        active:
          installed &&
          (type === 'theme' ? local.activeThemeMarketplaceId === catalogId : type === 'iconTheme' ? local.activeIconMarketplaceId === catalogId : false),
        themePreviewTokens: type === 'theme' ? local.themePreviewTokens?.get(catalogId) : undefined,
      };
    });
}

export async function downloadPublishedMarketplacePackage(
  item: MarketItem,
  api: {
    theme: (ref: string) => Promise<Record<string, unknown>>;
    icon: (ref: string) => Promise<Record<string, unknown>>;
    skill: (ref: string) => Promise<{ name: string; description: string; version: string | null; artifact: { files: unknown; scripts: unknown } }>;
  },
): Promise<{ packageJson: Record<string, unknown> }> {
  if (!item.apiCatalogRef) throw new Error(uiText('console.publication.reference.unavailable.bc61d3'));
  let packageJson: Record<string, unknown>;
  if (item.type === 'theme') packageJson = await api.theme(item.apiCatalogRef);
  else if (item.type === 'iconTheme') packageJson = await api.icon(item.apiCatalogRef);
  else if (item.type === 'skill') {
    const result = await api.skill(item.apiCatalogRef);
    packageJson = {
      name: result.name,
      description: result.description,
      version: result.version,
      files: result.artifact.files,
      scripts: result.artifact.scripts,
    };
  } else throw new Error(uiText('console.incompatible.publication.type.c8660b'));
  if (packageJson.version !== item.marketplaceCatalogVersion)
    throw new Error(uiText('console.the.catalog.version.changed.refresh.the.list.before.installing.21e818'));
  return { packageJson: { ...packageJson, type: item.type } };
}

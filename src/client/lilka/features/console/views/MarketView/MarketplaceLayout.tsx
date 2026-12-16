import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { ProjectPickerDialog } from '@/client/lilka/components/molecules/ProjectPickerDialog';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';
import { ResourceExplorer, ResourceListItem } from '@/client/lilka/components/shells/ResourceExplorer';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { resolveApiRestOrigin } from '@/client/lilka/config';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { MarketplaceCompactNavigation } from './MarketplaceCompactNavigation';
import { MarketplaceDetailPanel } from './MarketplaceDetailPanel';
import styles from './MarketplaceEditorial.module.css';
import { MarketplacePreviewDialog } from './MarketplacePreviewDialog';
import { MarketplacePublishDialog } from './MarketplacePublishDialog';
import { dispatchMarketInstall } from './marketInstall.handler';
import { countMarketplaceTypes, marketplaceTypeIcon as kindIcon, marketplaceTypeLabel as kindLabel, MARKETPLACE_TYPES } from './marketplaceTypes';
import {
  filterMarketItemsBySearch,
  filterMarketItemsByTab,
  marketplaceArtifactKey,
  sortMarketItems,
  toGitMarketplaceItems,
  toOfficialHookPackItems,
} from './marketView.mappers';
import {
  beginLoginGatedPurchase,
  clearPendingMarketplaceInstall,
  consumeCancelledMarketplaceCheckout,
  installPaidMarketplaceTool,
  readPendingMarketplaceInstall,
} from './paidMarketplace.handler';
import type { ListingSummary, MarketFilterId, MarketItem, MarketSortId } from './types';

// --- Category definitions for Column 1 ---

type MarketCategory = 'discover' | ListingSummary['type'] | 'installed';

type PaidListingRow = {
  id: string;
  artifactRef: string;
  artifactType: 'tool' | 'toolPack';
  version: string;
  digest: string;
  priceMinor: number;
  currency: string;
  status: string;
  publishedAt: string;
  support?: { description?: unknown };
  licenseCode?: string;
  permissions?: Record<string, unknown>;
};

type MarketplaceSourceState = 'loading' | 'ready' | 'degraded';

const MARKET_CATEGORIES: ContextNavItem[] = [
  { id: 'discover', label: uiText('components.discover.61c735'), icon: 'Search' },
  ...Object.entries(MARKETPLACE_TYPES).map(([id, meta]) => ({ id, label: meta.category, icon: meta.icon })),
  { id: 'installed', label: uiText('components.installed.242117'), icon: 'Check' },
];

// --- Sort options ---

const sortOptions: { id: MarketSortId; label: string }[] = [
  { id: 'recent', label: uiText('components.newest.23ea5d') },
  { id: 'trending', label: uiText('components.trending.5f8727') },
  { id: 'famous', label: uiText('components.most.popular.40a7e0') },
];

// --- Helpers ---

function collectMarketplaceIds(records: Array<{ marketplaceId?: unknown }> | undefined): Set<string> {
  return new Set((records ?? []).map((record) => record.marketplaceId).filter((value): value is string => typeof value === 'string' && value.length > 0));
}

function categoryToFilter(category: MarketCategory): MarketFilterId {
  if (category === 'discover' || category === 'installed') return 'all';
  return category;
}

function categoryLabel(category: MarketCategory): string {
  const found = MARKET_CATEGORIES.find((c) => c.id === category);
  return found?.label ?? 'Marketplace';
}

function isMarketCategory(value: string | null | undefined): value is MarketCategory {
  return Boolean(value && MARKET_CATEGORIES.some((item) => item.id === value));
}

// --- Main layout component ---

export function MarketplaceLayout({ initialCategory }: { initialCategory?: string } = {}) {
  const { getAccessToken, isAuthenticated, isMockAuth } = useAuth();
  const navigate = useNavigate();
  const workspaceRef = useRef<HTMLDivElement>(null);
  const [category, setCategory] = useState<MarketCategory>(() => (isMarketCategory(initialCategory) ? initialCategory : 'discover'));
  useEffect(() => {
    if (isMarketCategory(initialCategory)) setCategory(initialCategory);
  }, [initialCategory]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sort, setSort] = useState<MarketSortId>('recent');
  const [search, setSearch] = useState('');
  const [publishOpen, setPublishOpen] = useState(false);
  const [previewItem, setPreviewItem] = useState<MarketItem | null>(null);
  const [installationNotice, setInstallationNotice] = useState<string | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);
  const [installingItemId, setInstallingItemId] = useState<string | null>(null);
  const [pendingInstallItem, setPendingInstallItem] = useState<MarketItem | null>(null);
  const [paidItems, setPaidItems] = useState<MarketItem[]>([]);
  const [paidSourceState, setPaidSourceState] = useState<MarketplaceSourceState>('loading');
  const [paidReloadKey, setPaidReloadKey] = useState(0);
  const [revocationSourceState, setRevocationSourceState] = useState<MarketplaceSourceState>('loading');
  const [paidDetail, setPaidDetail] = useState<{ listingId: string; row: PaidListingRow; versions: PaidListingRow[] } | null>(null);
  const [pendingRemoval, setPendingRemoval] = useState<MarketItem | null>(null);

  const utils = trpc.useUtils();
  const filter = categoryToFilter(category);
  const apiOrigin = useMemo(() => resolveApiRestOrigin(), []);
  const marketplaceRequest = useCallback(
    async (path: string, init?: RequestInit) => {
      const token = await getAccessToken();
      if (!token) throw new Error(uiText('console.sign.in.to.buy.or.install.paid.packages.d43c0a'));
      const tenantId = localStorage.getItem('lilka:active-tenant-id');
      if (!tenantId) throw new Error(uiText('components.select.a.tenant.before.continuing.710434'));
      const response = await fetch(`${apiOrigin}${path}`, {
        ...init,
        headers: {
          authorization: `Bearer ${token}`,
          'x-lilka-tenant-id': tenantId,
          'content-type': 'application/json',
          ...init?.headers,
        },
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body?.error?.message ?? body?.message ?? uiText('console.marketplace.api.failure.1fe1dc'));
      return body;
    },
    [apiOrigin, getAccessToken],
  );

  useEffect(() => {
    void paidReloadKey;
    const controller = new AbortController();
    void fetch(`${apiOrigin}/v1/marketplace/listings?limit=200`, {
      signal: controller.signal,
    })
      .then((response) => {
        if (response.status === 404) return null;
        return response.ok ? (response.json() as Promise<PaidListingRow[]>) : Promise.reject(new Error('paid catalog unavailable'));
      })
      .then((rows) => {
        if (!rows) {
          setPaidItems([]);
          setPaidSourceState('ready');
          return;
        }
        setPaidItems(
          rows
            .filter((row) => row.priceMinor > 0 && (row.artifactType === 'tool' || row.artifactType === 'toolPack'))
            .map((row) => ({
              id: `paid-marketplace:${row.id}`,
              sellerId: null,
              sellerName: 'Marketplace seller',
              sellerAvatarUrl: null,
              type: row.artifactType,
              title: row.artifactRef,
              description: String(row.support?.description ?? uiText('console.paid.package.db8254', { value0: row.version })),
              tags: ['paid', row.artifactType],
              price: row.priceMinor,
              currency: row.currency,
              status: row.status,
              downloadCount: 0,
              createdAt: row.publishedAt,
              publishedAt: row.publishedAt,
              paidListingVersionId: row.id,
              marketplaceCatalogVersion: row.version,
              artifactRef: row.artifactRef,
              paidDigest: row.digest,
              sourceLabel: uiText('components.lilka.marketplace.paid.72b841'),
              installable: true,
            })),
        );
        setPaidSourceState('ready');
      })
      .catch((error) => {
        if (!(error instanceof DOMException && error.name === 'AbortError')) {
          setPaidSourceState('degraded');
          console.warn('Paid Marketplace catalog is unavailable', error);
        }
      });
    return () => controller.abort();
  }, [apiOrigin, paidReloadKey]);

  const catalogQuery = trpc.marketplaceCatalogRouter.browseMarketplaceCatalog.useQuery(
    {
      query: search.trim(),
      limit: 200,
    },
    { staleTime: 45_000 },
  );
  const downloadPackage = trpc.marketplaceCatalogRouter.downloadMarketplacePackage.useMutation();
  const installGitPlugin = trpc.marketplaceCatalogRouter.installGitPlugin.useMutation();
  const installDotAgentsHook = trpc.hookConfigurationRouter.writeDotAgentsHook.useMutation();
  const installHookBundle = trpc.hookConfigurationRouter.installHookBundle.useMutation();
  const installOfficialHookPack = trpc.hookConfigurationRouter.installOfficialHookPack.useMutation();
  const deleteOfficialHookPack = trpc.hookConfigurationRouter.deleteDotAgentsHookPack.useMutation();
  const officialHookPacksQuery = trpc.hookConfigurationRouter.listOfficialHookPacks.useQuery({ projectId: null }, { staleTime: 30_000 });
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const [hookInstallAgent, setHookInstallAgent] = useState('');
  const installationsQuery = trpc.marketplaceCatalogRouter.listMarketplaceInstallations.useQuery(undefined, { staleTime: 30_000 });
  const recordInstallation = trpc.marketplaceCatalogRouter.recordMarketplaceInstallation.useMutation();
  const forgetInstallation = trpc.marketplaceCatalogRouter.forgetMarketplaceInstallation.useMutation();

  const localThemesQuery = trpc.appearanceThemeRouter.queryAppearanceThemes.useQuery(undefined, {
    staleTime: 30_000,
  });
  const localIconsQuery = trpc.appearanceIconRouter.queryAppearanceIcons.useQuery(undefined, {
    staleTime: 30_000,
  });
  const activeThemeQuery = trpc.appearanceThemeRouter.queryActiveAppearanceTheme.useQuery(undefined, {
    staleTime: 30_000,
  });
  const activeIconQuery = trpc.appearanceIconRouter.queryActiveAppearanceIcon.useQuery(undefined, {
    staleTime: 30_000,
  });
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery(undefined, { staleTime: 30_000 });
  const projectIds = useMemo(() => (projectsQuery.data ?? []).map((project) => project.id), [projectsQuery.data]);
  const globalCustomToolsQuery = trpc.customToolRouter.list.useQuery({ projectId: null }, { staleTime: 30_000 });
  const customToolQueries = trpc.useQueries((t) => projectIds.map((projectId) => t.customToolRouter.list({ projectId }, { staleTime: 30_000 })));
  const officialPacksQuery = trpc.toolRouter.listOfficialPacks.useQuery({ projectId: null }, { staleTime: 30_000 });
  const pluginsQuery = trpc.pluginRouter.listPlugins.useQuery(undefined, { staleTime: 30_000 });

  const invalidateLocalAppearance = () => {
    void utils.appearanceThemeRouter.queryAppearanceThemes.invalidate();
    void utils.appearanceThemeRouter.queryActiveAppearanceTheme.invalidate();
    void utils.appearanceIconRouter.queryAppearanceIcons.invalidate();
    void utils.appearanceIconRouter.queryActiveAppearanceIcon.invalidate();
    void utils.appearanceIconRouter.resolveAppearanceIcons.invalidate();
  };

  const saveAppearanceTheme = trpc.appearanceThemeRouter.saveAppearanceTheme.useMutation({
    onSuccess: () => {
      invalidateLocalAppearance();
      setInstallError(null);
      setPreviewItem(null);
    },
    onError: (error) => {
      setInstallError(error.message ?? uiText('console.failed.to.save.the.theme.locally.ed6bc9'));
    },
  });
  const saveAppearanceIcon = trpc.appearanceIconRouter.saveAppearanceIcon.useMutation({
    onSuccess: () => {
      invalidateLocalAppearance();
      setInstallError(null);
      setPreviewItem(null);
    },
    onError: (error) => {
      setInstallError(error.message ?? uiText('console.failed.to.save.icons.locally.6f8dfd'));
    },
  });

  const saveRemoteSkill = trpc.skillRouter.saveRemoteSkill.useMutation({
    onSuccess: () => {
      void utils.skillRouter.querySkills.invalidate();
      setInstallError(null);
      setPreviewItem(null);
    },
    onError: (error) => {
      setInstallError(error.message ?? uiText('console.failed.to.save.the.skill.locally.cafde4'));
    },
  });
  const installCatalogSkill = trpc.skillRouter.installCatalogSkill.useMutation({
    onSuccess: () => {
      void utils.skillRouter.querySkills.invalidate();
      setInstallError(null);
      setPreviewItem(null);
    },
    onError: (error) => {
      setInstallError(error.message ?? uiText('console.failed.to.install.the.skill.from.the.public.catalog.b20baf'));
    },
  });

  const importPackage = trpc.lineRouter.importMarketplacePackage.useMutation({
    onSuccess: (result) => {
      setInstallationNotice(result.migration ?? null);
      void utils.agentRouter.queryAgents.invalidate();
      void utils.lineRouter.queryLines.invalidate();
      setInstallError(null);
      setPreviewItem(null);
    },
    onError: (error) => {
      setInstallError(error.message ?? uiText('console.failed.to.import.the.marketplace.package.6a20b7'));
    },
  });
  const saveMarketplaceTool = trpc.customToolRouter.saveTool.useMutation();
  const saveMarketplacePack = trpc.customToolRouter.savePack.useMutation();
  const installOfficialPack = trpc.toolRouter.installOfficialPack.useMutation();
  const uninstallToolPack = trpc.toolRouter.uninstallToolPack.useMutation();
  const removeMarketplaceTool = trpc.customToolRouter.remove.useMutation();
  const removeMarketplacePack = trpc.customToolRouter.removePack.useMutation();
  const removeMarketplaceTheme = trpc.appearanceThemeRouter.deleteAppearanceTheme.useMutation();
  const removeMarketplaceIcon = trpc.appearanceIconRouter.deleteAppearanceIcon.useMutation();
  const removeMarketplacePlugin = trpc.pluginRouter.removePlugin.useMutation();
  const applyToolRevocations = trpc.customToolRouter.applyRevocations.useMutation();
  const applyRevocations = applyToolRevocations.mutateAsync;

  useEffect(() => {
    const controller = new AbortController();
    void fetch(`${apiOrigin}/v1/marketplace/revocations`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (response.status === 404) return null;
        if (!response.ok) throw new Error(`Revocation refresh failed (${response.status})`);
        return response.json() as Promise<
          Array<{
            listingVersionId: string;
            artifactRef: string;
            version: string;
            digest: string;
            reason: string;
          }>
        >;
      })
      .then((revocations) => (revocations ? applyRevocations({ revocations }) : { suspended: 0 }))
      .then(({ suspended }) => {
        setRevocationSourceState('ready');
        if (suspended) void utils.customToolRouter.list.invalidate();
      })
      .catch((error) => {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        setRevocationSourceState('degraded');
        console.warn('Marketplace revocation refresh is unavailable', error);
      });
    return () => controller.abort();
  }, [apiOrigin, applyRevocations, utils.customToolRouter.list]);

  const localInstallState = useMemo(() => {
    const installedThemeMarketplaceIds = collectMarketplaceIds(localThemesQuery.data);
    const installedIconMarketplaceIds = collectMarketplaceIds(localIconsQuery.data);
    const installedToolArtifacts = new Set<string>();
    const removalTargets = new Map<string, MarketItem['removalTarget']>();
    for (const [kind, records] of [
      ['theme', localThemesQuery.data],
      ['iconTheme', localIconsQuery.data],
    ] as const) {
      for (const record of records ?? [])
        if (typeof record.marketplaceId === 'string' && typeof record.id === 'string')
          removalTargets.set(`${kind}:${record.marketplaceId}`, { kind, id: record.id, marketplaceId: record.marketplaceId });
    }
    const installedArtifacts = new Set<string>();
    for (const raw of installationsQuery.data ?? []) {
      const installation = raw as {
        catalog?: 'public' | 'paid';
        catalogId?: string;
        version?: string;
        digest?: string;
      };
      if (installation.catalog && installation.catalogId && installation.version) {
        installedArtifacts.add(marketplaceArtifactKey(installation.catalog, installation.catalogId, installation.version, installation.digest));
      }
    }
    const installedOfficialPackSlugs = new Set<string>();
    const officialPackRemovalTargets = new Map<string, MarketItem['removalTarget']>();
    for (const pack of officialPacksQuery.data ?? []) {
      if (pack.installedInUser) {
        installedOfficialPackSlugs.add(pack.slug);
        officialPackRemovalTargets.set(pack.slug, {
          kind: 'officialToolPack',
          packSlug: pack.slug,
          scope: 'user',
          projectId: null,
        });
      }
    }
    const allCustomToolDatasets = [globalCustomToolsQuery.data, ...customToolQueries.map((query) => query.data)];
    for (const rawResult of allCustomToolDatasets) {
      const result = rawResult as
        | {
            tools?: Array<{ origin?: Record<string, unknown> | null; version?: string | null; ref?: string | null; projectId?: string | null }>;
            packs?: Array<{ origin?: Record<string, unknown> | null; version?: string | null; ref?: string | null; projectId?: string | null }>;
          }
        | undefined;
      for (const record of [...(result?.tools ?? []), ...(result?.packs ?? [])]) {
        const listingId = record.origin?.listingId;
        const catalog = record.origin?.catalog;
        const digest = record.origin?.digest;
        if ((catalog === 'public' || catalog === 'paid') && typeof listingId === 'string' && typeof record.version === 'string') {
          installedToolArtifacts.add(marketplaceArtifactKey(catalog, listingId, record.version, typeof digest === 'string' ? digest : undefined));
          const key = marketplaceArtifactKey(catalog, listingId, record.version, typeof digest === 'string' ? digest : undefined);
          if (record.ref) {
            removalTargets.set(key, {
              kind: (result?.packs ?? []).includes(record as never) ? 'toolPack' : 'tool',
              projectId: record.projectId ?? null,
              ref: record.ref,
            });
          }
        }
      }
    }
    const installedPluginCatalogRefs = new Set<string>();
    for (const plugin of pluginsQuery.data ?? []) {
      if (plugin.provenance.startsWith('marketplace:')) {
        const catalogRef = plugin.provenance.slice('marketplace:'.length);
        installedPluginCatalogRefs.add(catalogRef);
        removalTargets.set(`plugin:${catalogRef}`, { kind: 'plugin', pluginId: plugin.id });
      }
    }
    return {
      installedSkillRefs: new Set<string>(),
      installedThemeMarketplaceIds,
      themePreviewTokens: new Map(
        (localThemesQuery.data ?? [])
          .filter((theme) => typeof theme.marketplaceId === 'string')
          .map((theme) => [theme.marketplaceId as string, theme.tokens as Record<string, string>]),
      ),
      installedIconMarketplaceIds,
      activeThemeMarketplaceId:
        typeof activeThemeQuery.data?.marketplaceId === 'string' && activeThemeQuery.data.marketplaceId.length > 0 ? activeThemeQuery.data.marketplaceId : null,
      activeIconMarketplaceId:
        typeof activeIconQuery.data?.marketplaceId === 'string' && activeIconQuery.data.marketplaceId.length > 0 ? activeIconQuery.data.marketplaceId : null,
      installedToolArtifacts,
      installedOfficialPackSlugs,
      officialPackRemovalTargets,
      installedPluginCatalogRefs,
      removalTargets,
      installedArtifacts,
    };
  }, [
    activeIconQuery.data?.marketplaceId,
    activeThemeQuery.data?.marketplaceId,
    customToolQueries,
    globalCustomToolsQuery.data,
    officialPacksQuery.data,
    localIconsQuery.data,
    localThemesQuery.data,
    pluginsQuery.data,
    installationsQuery.data,
  ]);

  const officialHookPackItems = useMemo(() => toOfficialHookPackItems(officialHookPacksQuery.data ?? []), [officialHookPacksQuery.data]);

  const items: MarketItem[] = useMemo(() => {
    const allItems = sortMarketItems(
      filterMarketItemsByTab(
        [
          ...officialHookPackItems,
          ...toGitMarketplaceItems(catalogQuery.data ?? [], localInstallState),
          ...paidItems.map((item) => ({
            ...item,
            installed:
              localInstallState.installedToolArtifacts.has(
                marketplaceArtifactKey('paid', item.paidListingVersionId ?? '', item.marketplaceCatalogVersion ?? '', item.paidDigest),
              ) ||
              localInstallState.installedArtifacts.has(
                marketplaceArtifactKey('paid', item.artifactRef ?? '', item.marketplaceCatalogVersion ?? '', item.paidDigest),
              ),
            versionChangeAvailable: [...localInstallState.installedArtifacts].some(
              (key) =>
                key.startsWith(`paid:${item.artifactRef ?? ''}@`) &&
                key !== marketplaceArtifactKey('paid', item.artifactRef ?? '', item.marketplaceCatalogVersion ?? '', item.paidDigest),
            ),
            removalTarget: localInstallState.removalTargets.get(
              marketplaceArtifactKey('paid', item.paidListingVersionId ?? '', item.marketplaceCatalogVersion ?? '', item.paidDigest),
            ),
          })),
        ],
        filter,
      ),
      sort,
    );

    // Apply category-specific secondary filtering
    const searched = filterMarketItemsBySearch(allItems, search);
    if (category === 'installed') return searched.filter((i) => i.installed || i.active);
    return searched;
  }, [catalogQuery.data, category, filter, localInstallState, officialHookPackItems, paidItems, search, sort]);

  const selectedItem = useMemo(() => {
    const item = items.find((candidate) => candidate.id === selectedId) ?? null;
    if (!item?.paidListingVersionId || paidDetail?.listingId !== item.paidListingVersionId) return item;
    return {
      ...item,
      description: String(paidDetail.row.support?.description ?? item.description),
      detail: {
        version: paidDetail.row.version,
        digest: paidDetail.row.digest,
        licenseCode: paidDetail.row.licenseCode ?? uiText('console.not.provided.0cd27e'),
        permissions: paidDetail.row.permissions ?? {},
        support: paidDetail.row.support ?? {},
        availableVersions: paidDetail.versions.map((version) => version.version),
      },
    };
  }, [items, paidDetail, selectedId]);

  useEffect(() => {
    const item = items.find((candidate) => candidate.id === selectedId);
    if (!item?.paidListingVersionId || !item.artifactRef) {
      setPaidDetail(null);
      return;
    }
    const controller = new AbortController();
    const listingPath = `/v1/marketplace/listings/${encodeURIComponent(item.paidListingVersionId)}`;
    const versionsPath = `/v1/marketplace/artifacts/${encodeURIComponent(item.type)}/${encodeURIComponent(item.artifactRef)}/versions`;
    void Promise.all([
      fetch(`${apiOrigin}${listingPath}`, { signal: controller.signal }).then((response) => {
        if (!response.ok) throw new Error(`Listing detail failed (${response.status})`);
        return response.json() as Promise<PaidListingRow>;
      }),
      fetch(`${apiOrigin}${versionsPath}`, { signal: controller.signal }).then((response) => {
        if (!response.ok) throw new Error(`Listing versions failed (${response.status})`);
        return response.json() as Promise<PaidListingRow[]>;
      }),
    ])
      .then(([row, versions]) => setPaidDetail({ listingId: item.paidListingVersionId as string, row, versions }))
      .catch((error) => {
        if (!(error instanceof DOMException && error.name === 'AbortError')) console.warn('Paid Marketplace detail is unavailable', error);
      });
    return () => controller.abort();
  }, [apiOrigin, items, selectedId]);

  // --- Catalog query status ---

  const isLoading = catalogQuery.isLoading;
  const hasBlockingLoadError = catalogQuery.isError && !catalogQuery.data?.length && !paidItems.length;
  const sourceWarnings = [
    ...(catalogQuery.isError
      ? [
          catalogQuery.data?.length
            ? uiText('console.the.git.catalog.is.using.its.last.valid.cached.215ad1')
            : uiText('console.the.git.catalog.is.unavailable.other.items.remain.available.601a96'),
        ]
      : []),
    ...(paidSourceState === 'degraded' ? [uiText('console.the.paid.catalog.is.unavailable.public.items.remain.available.517af7')] : []),
    ...(revocationSourceState === 'degraded' ? [uiText('console.could.not.refresh.revocations.check.the.status.before.using.127ec3')] : []),
  ];
  const reloadCatalog = () => {
    setPaidSourceState('loading');
    setPaidReloadKey((value) => value + 1);
    void catalogQuery.refetch();
  };

  // --- Counts for categories ---

  const categoryCounts = useMemo(() => {
    const allItems = [
      ...officialHookPackItems,
      ...toGitMarketplaceItems(catalogQuery.data ?? [], localInstallState),

      ...paidItems.map((item) => ({
        ...item,
        installed:
          localInstallState.installedToolArtifacts.has(
            marketplaceArtifactKey('paid', item.paidListingVersionId ?? '', item.marketplaceCatalogVersion ?? '', item.paidDigest),
          ) ||
          localInstallState.installedArtifacts.has(
            marketplaceArtifactKey('paid', item.artifactRef ?? '', item.marketplaceCatalogVersion ?? '', item.paidDigest),
          ),
        versionChangeAvailable: [...localInstallState.installedArtifacts].some(
          (key) =>
            key.startsWith(`paid:${item.artifactRef ?? ''}@`) &&
            key !== marketplaceArtifactKey('paid', item.artifactRef ?? '', item.marketplaceCatalogVersion ?? '', item.paidDigest),
        ),
        removalTarget: localInstallState.removalTargets.get(
          marketplaceArtifactKey('paid', item.paidListingVersionId ?? '', item.marketplaceCatalogVersion ?? '', item.paidDigest),
        ),
      })),
    ];

    return countMarketplaceTypes(allItems);
  }, [catalogQuery.data, localInstallState, officialHookPackItems, paidItems]);

  const categoriesWithCounts = useMemo(
    () =>
      MARKET_CATEGORIES.map((c) => ({
        ...c,
        count: categoryCounts[c.id as MarketCategory],
      })),
    [categoryCounts],
  );

  // --- Install handlers ---

  const handlePreview = (item: MarketItem) => {
    setInstallError(null);
    setPreviewItem(item);
  };

  const handleInstall = (item: ListingSummary) => {
    setInstallError(null);
    const marketItem = item as MarketItem;
    if (installingItemId && installingItemId !== marketItem.id) return;

    if (
      (marketItem.type === 'agent' ||
        marketItem.type === 'line' ||
        marketItem.type === 'tool' ||
        marketItem.type === 'toolPack' ||
        marketItem.type === 'plugin' ||
        marketItem.type === 'hook') &&
      (marketItem.marketplaceCatalogId || marketItem.paidListingVersionId || marketItem.officialPackSlug || marketItem.officialHookPackSlug)
    ) {
      setPendingInstallItem(marketItem);
      return;
    }

    executeInstall(marketItem);
  };

  const executeInstall = (marketItem: MarketItem, projectId?: string | null) => {
    setInstallationNotice(null);
    setInstallingItemId(marketItem.id);
    if (marketItem.paidListingVersionId) {
      if (!projectId) {
        setInstallError(uiText('console.select.a.project.to.install.this.paid.tool.5a354c'));
        setInstallingItemId(null);
        return;
      }
      // Paid items stay visible while signed out; the login check is deferred to
      // the moment of purchase. Persist the intent, then redirect to /login and
      // resume automatically once authenticated (see the resume effect below).
      if (!isAuthenticated && !isMockAuth) {
        beginLoginGatedPurchase({ listingId: marketItem.paidListingVersionId, projectId });
        setInstallingItemId(null);
        setInstallationNotice(uiText('console.sign.in.to.buy.or.install.paid.packages.d43c0a'));
        navigate('/login');
        return;
      }
      void installPaidMarketplaceTool({
        item: marketItem,
        projectId,
        request: marketplaceRequest,
        saveTool: (input) => saveMarketplaceTool.mutateAsync(input as never),
        savePack: (input) => saveMarketplacePack.mutateAsync(input as never),
      })
        .then((result) => {
          if (result === 'installed') {
            void recordInstallation
              .mutateAsync({
                catalog: 'paid',
                artifactType: marketItem.type,
                catalogId: marketItem.artifactRef as string,
                version: marketItem.marketplaceCatalogVersion ?? '',
                digest: marketItem.paidDigest ?? '',
                projectId,
              })
              .then(() => utils.marketplaceCatalogRouter.listMarketplaceInstallations.invalidate());
            void utils.customToolRouter.list.invalidate({ projectId });
            setPreviewItem(null);
          }
        })
        .catch((error) => setInstallError(error instanceof Error ? error.message : String(error)))
        .finally(() => {
          setInstallingItemId(null);
          setPendingInstallItem(null);
        });
      return;
    }

    void dispatchMarketInstall(marketItem, {
      saveAppearanceTheme: (input) => saveAppearanceTheme.mutateAsync(input) as Promise<{ id: string }>,
      saveAppearanceIcon: (input) => saveAppearanceIcon.mutateAsync(input) as Promise<{ id: string }>,
      saveRemoteSkill: (input) => saveRemoteSkill.mutateAsync(input),
      importPackage: (input) =>
        importPackage.mutateAsync({
          packageJson: input,
          projectId: projectId ?? undefined,
          ...(marketItem.marketplaceCatalogId && marketItem.marketplaceCatalogVersion
            ? {
                source: {
                  catalog: 'public' as const,
                  catalogId: marketItem.marketplaceCatalogId,
                  version: marketItem.marketplaceCatalogVersion,
                  digest: marketItem.paidDigest ?? '',
                },
              }
            : {}),
        }),
      installCatalogSkill: (input) => installCatalogSkill.mutateAsync(input),
      downloadPackage: (input) => downloadPackage.mutateAsync(input),
      installGitPlugin: (input) => installGitPlugin.mutateAsync(input),
      installDotAgentsHook: (input) => installDotAgentsHook.mutateAsync(input),
      installHookBundle: (input) => installHookBundle.mutateAsync(input),
      installOfficialHookPack: (input) => installOfficialHookPack.mutateAsync(input),
      agentName: hookInstallAgent || undefined,
      installOfficialPack: (input) => installOfficialPack.mutateAsync(input),
      saveTool: (input) => saveMarketplaceTool.mutateAsync(input as never),
      savePack: (input) => saveMarketplacePack.mutateAsync(input as never),
      projectId: projectId ?? null,
    })
      .then(async (result) => {
        if (
          !marketItem.officialPackSlug &&
          !marketItem.officialHookPackSlug &&
          marketItem.marketplaceCatalogId &&
          marketItem.marketplaceCatalogVersion &&
          marketItem.type !== 'agent' &&
          marketItem.type !== 'line' &&
          marketItem.type !== 'skill'
        ) {
          await recordInstallation.mutateAsync({
            catalog: 'public',
            artifactType: marketItem.type,
            catalogId: marketItem.marketplaceCatalogId,
            version: marketItem.marketplaceCatalogVersion,
            digest: marketItem.paidDigest ?? '',
            projectId: projectId ?? undefined,
            target: result && typeof result === 'object' ? (result as Record<string, unknown>) : null,
          });
        }
        await utils.marketplaceCatalogRouter.listMarketplaceInstallations.invalidate();
        if (marketItem.type === 'theme' || marketItem.type === 'iconTheme') invalidateLocalAppearance();
        if (marketItem.type === 'skill') void utils.skillRouter.querySkills.invalidate();
        if (marketItem.type === 'agent' || marketItem.type === 'line') {
          void utils.agentRouter.queryAgents.invalidate();
          void utils.lineRouter.queryLines.invalidate();
          void utils.projectRouter.queryProjects.invalidate();
        }
        if (marketItem.type === 'tool' || marketItem.type === 'toolPack') {
          void utils.customToolRouter.list.invalidate();
          void utils.toolRouter.listOfficialPacks.invalidate();
          void utils.toolRouter.listScopedTools.invalidate();
          void utils.toolRouter.queryTools.invalidate();
          void utils.toolGroupRouter.queryToolGroups.invalidate();
        }
        if (marketItem.type === 'plugin') void utils.pluginRouter.listPlugins.invalidate();
        if (marketItem.type === 'hook') {
          void utils.hookConfigurationRouter.listOfficialHookPacks.invalidate();
          void utils.hookConfigurationRouter.listDotAgentsHookPacks.invalidate();
          if (projectId) void utils.hookConfigurationRouter.listDotAgentsHookFiles.invalidate({ projectId });
        }
      })
      .catch((error) => {
        setInstallError(error instanceof Error ? error.message : uiText('console.failed.to.install.the.marketplace.item.538231'));
      })
      .finally(() => {
        setInstallingItemId(null);
        setPendingInstallItem(null);
      });
  };

  const handleProjectPickerSelect = (projectId: string) => {
    if (!pendingInstallItem) return;
    executeInstall(pendingInstallItem, projectId);
  };

  const handleProjectPickerSelectGlobal = () => {
    if (!pendingInstallItem) return;
    executeInstall(pendingInstallItem, null);
  };

  const executeRemoval = async () => {
    const target = pendingRemoval?.removalTarget;
    if (!target) return;
    try {
      if (target.kind === 'theme') await removeMarketplaceTheme.mutateAsync({ id: target.id, expectedMarketplaceId: target.marketplaceId });
      else if (target.kind === 'iconTheme') await removeMarketplaceIcon.mutateAsync({ id: target.id, expectedMarketplaceId: target.marketplaceId });
      else if (target.kind === 'plugin') await removeMarketplacePlugin.mutateAsync({ pluginId: target.pluginId });
      else if (target.kind === 'officialToolPack')
        await uninstallToolPack.mutateAsync({ packSlug: target.packSlug, scope: target.scope, projectId: target.projectId ?? null });
      else if (target.kind === 'officialHookPack')
        await deleteOfficialHookPack.mutateAsync({ packSlug: target.packSlug, scope: target.scope, projectId: target.projectId ?? null });
      else if (target.kind === 'toolPack') await removeMarketplacePack.mutateAsync({ projectId: target.projectId ?? null, packRef: target.ref, force: false });
      else await removeMarketplaceTool.mutateAsync({ projectId: target.projectId ?? null, toolRef: target.ref, force: false });
      if (target.kind !== 'officialToolPack' && target.kind !== 'officialHookPack' && pendingRemoval?.marketplaceCatalogId) {
        await forgetInstallation.mutateAsync({
          catalog: 'public',
          artifactType: pendingRemoval.type,
          catalogId: pendingRemoval.marketplaceCatalogId,
          projectId: 'projectId' in target ? (target.projectId ?? undefined) : undefined,
        });
      } else if (pendingRemoval?.paidListingVersionId) {
        await forgetInstallation.mutateAsync({
          catalog: 'paid',
          artifactType: pendingRemoval.type,
          catalogId: pendingRemoval.artifactRef ?? pendingRemoval.paidListingVersionId,
          projectId: 'projectId' in target ? (target.projectId ?? undefined) : undefined,
        });
      }
      await Promise.all([
        utils.appearanceThemeRouter.queryAppearanceThemes.invalidate(),
        utils.appearanceThemeRouter.queryActiveAppearanceTheme.invalidate(),
        utils.appearanceIconRouter.queryAppearanceIcons.invalidate(),
        utils.appearanceIconRouter.queryActiveAppearanceIcon.invalidate(),
        utils.pluginRouter.listPlugins.invalidate(),
        utils.customToolRouter.list.invalidate(),
        utils.toolRouter.listOfficialPacks.invalidate(),
        utils.hookConfigurationRouter.listOfficialHookPacks.invalidate(),
        utils.hookConfigurationRouter.listDotAgentsHookPacks.invalidate(),
        utils.toolRouter.listScopedTools.invalidate(),
        utils.toolRouter.queryTools.invalidate(),
        utils.toolGroupRouter.queryToolGroups.invalidate(),
        utils.marketplaceCatalogRouter.listMarketplaceInstallations.invalidate(),
      ]);
      setSelectedId(null);
      setPendingRemoval(null);
    } catch (error) {
      setInstallError(error instanceof Error ? error.message : uiText('console.could.not.remove.the.item.387ff6'));
    }
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: checkout/login resume is intentionally one-shot for the returned listing.
  useEffect(() => {
    if (consumeCancelledMarketplaceCheckout()) {
      setInstallationNotice(uiText('components.checkout.canceled.select.the.resource.again.to.continue.aff9af'));
      return;
    }
    const pending = readPendingMarketplaceInstall();
    if (!pending || installingItemId) return;

    const isCheckoutSuccess = new URL(window.location.href).searchParams.get('marketplaceCheckout') === 'success';
    // Two resume triggers share the same pending intent:
    //  - returning from Stripe checkout (marketplaceCheckout=success), and
    //  - returning authenticated after a login-gated purchase.
    if (!isCheckoutSuccess && !isAuthenticated && !isMockAuth) return;

    const item = paidItems.find((candidate) => candidate.paidListingVersionId === pending.listingId);
    if (!item) return;

    if (isCheckoutSuccess) {
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete('marketplaceCheckout');
      window.history.replaceState({}, '', cleanUrl);
    } else {
      // Login-gated resume: the pending intent is re-persisted by the paid flow
      // if another purchase step (checkout) is still needed, so clear it now to
      // avoid a loop and let executeInstall re-drive the flow.
      clearPendingMarketplaceInstall();
    }
    executeInstall(item, pending.projectId);
  }, [paidItems, installingItemId, isAuthenticated, isMockAuth]);

  const isInstalling =
    installingItemId !== null ||
    saveAppearanceTheme.isPending ||
    saveAppearanceIcon.isPending ||
    saveRemoteSkill.isPending ||
    installCatalogSkill.isPending ||
    installOfficialPack.isPending ||
    installOfficialHookPack.isPending ||
    importPackage.isPending;

  return (
    <div ref={workspaceRef} className={styles.workspace} data-marketplace-selection={selectedItem ? 'true' : 'false'}>
      <WorkspaceShell responsiveCss="" surface="marketplace">
        <MarketplaceCompactNavigation
          categories={categoriesWithCounts}
          category={category}
          selected={Boolean(selectedItem)}
          onCategoryChange={(id) => {
            setCategory(id as MarketCategory);
            setSelectedId(null);
          }}
          onBack={() => {
            setSelectedId(null);
            requestAnimationFrame(() => workspaceRef.current?.querySelector<HTMLInputElement>('[data-resource-explorer] input')?.focus());
          }}
          notice={installationNotice}
          error={installError}
          busy={isInstalling}
        />
        <ContextNav
          items={categoriesWithCounts}
          activeId={category}
          onSelect={(id) => {
            setCategory(id as MarketCategory);
            setSelectedId(null);
          }}
          ariaLabel={uiText('components.marketplace.categories.d34a5b')}
          variant="explorer"
        />
        <MarketplaceExplorer
          items={items}
          selectedId={selectedId}
          isLoading={isLoading}
          isPaidLoading={paidSourceState === 'loading'}
          hasError={hasBlockingLoadError}
          sort={sort}
          onSortChange={setSort}
          search={search}
          onSearchChange={setSearch}
          onSelect={(id) => {
            setSelectedId(id);
            setInstallError(null);
          }}
          onPublish={() => setPublishOpen(true)}
          onReload={reloadCatalog}
          sourceWarnings={sourceWarnings}
        />
        <div className={styles.contentPane}>
          <MarketplaceContentArea
            installationNotice={installationNotice}
            selectedItem={selectedItem}
            category={category}
            isInstalling={isInstalling}
            installError={installError}
            onInstall={handleInstall}
            onRemove={setPendingRemoval}
            onPreview={handlePreview}
            onPublish={() => setPublishOpen(true)}
          />
        </div>
        {/* Dialogs — preserved from original */}
        {publishOpen && <MarketplacePublishDialog onClose={() => setPublishOpen(false)} onPublished={() => undefined} />}
        {previewItem && (
          <MarketplacePreviewDialog
            item={previewItem}
            isInstalling={isInstalling}
            installError={installError}
            onClose={() => {
              if (!isInstalling) {
                setInstallError(null);
                setPreviewItem(null);
              }
            }}
            onInstall={handleInstall}
          />
        )}
        {pendingInstallItem && !installingItemId && (
          <ProjectPickerDialog
            title={uiText('console.install.in.project.8c8001')}
            description={uiText('console.select.the.project.where.you.want.to.install.df7aa7', { value0: pendingInstallItem.title })}
            allowGlobal={
              !pendingInstallItem.paidListingVersionId &&
              (pendingInstallItem.type === 'tool' ||
                pendingInstallItem.type === 'toolPack' ||
                pendingInstallItem.type === 'plugin' ||
                Boolean(pendingInstallItem.officialHookPackSlug))
            }
            globalLabel={
              pendingInstallItem.type === 'plugin'
                ? 'Global (~/.agents/plugins)'
                : pendingInstallItem.type === 'hook'
                  ? 'Global (~/.agents/hooks)'
                  : 'Global (~/.agents/tools)'
            }
            globalDescription="Disponível em todos os projetos, editável diretamente em ~/.agents/"
            onSelectGlobal={handleProjectPickerSelectGlobal}
            onSelect={handleProjectPickerSelect}
            onClose={() => setPendingInstallItem(null)}
            isPending={Boolean(installingItemId)}
            extra={
              pendingInstallItem.type === 'hook' ? (
                <label style={{ display: 'grid', gap: 6, marginTop: 12 }}>
                  <span style={{ fontSize: 12, opacity: 0.7 }}>{uiText('marketplace.hooks.bindAgentOptional')}</span>
                  <select
                    value={hookInstallAgent}
                    onChange={(event) => setHookInstallAgent(event.target.value)}
                    style={{ padding: '6px 8px', borderRadius: 6, border: '1px solid var(--lk-border)', background: 'var(--lk-bg-2)', color: 'inherit' }}
                  >
                    <option value="">{uiText('marketplace.hooks.projectScope')}</option>
                    {(agentsQuery.data ?? []).map((agent) => (
                      <option key={agent.id} value={agent.name}>
                        {agent.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : undefined
            }
          />
        )}
        <ConfirmDialog
          isOpen={Boolean(pendingRemoval)}
          title={uiText('console.remove.marketplace.item.0e60eb')}
          message={uiText(
            pendingRemoval?.type === 'theme' || pendingRemoval?.type === 'iconTheme'
              ? 'marketplace.remove.appearance'
              : 'console.this.removes.and.its.local.projections.active.references.5bd48f',
            { value0: pendingRemoval?.title ?? '' },
          )}
          confirmLabel={uiText('chat.remove.4bd4ea')}
          isPending={
            removeMarketplaceTool.isPending ||
            removeMarketplacePack.isPending ||
            uninstallToolPack.isPending ||
            deleteOfficialHookPack.isPending ||
            removeMarketplacePlugin.isPending ||
            removeMarketplaceTheme.isPending ||
            removeMarketplaceIcon.isPending
          }
          errorMessage={installError}
          onConfirm={() => void executeRemoval()}
          onCancel={() => setPendingRemoval(null)}
        />
      </WorkspaceShell>
    </div>
  );
}

// --- Column 2: Explorer ---

interface MarketplaceExplorerProps {
  items: MarketItem[];
  selectedId: string | null;
  isLoading: boolean;
  isPaidLoading?: boolean;
  hasError: boolean;
  sort: MarketSortId;
  onSortChange: (sort: MarketSortId) => void;
  search: string;
  onSearchChange: (value: string) => void;
  onSelect: (id: string) => void;
  onPublish: () => void;
  onReload: () => void;
  sourceWarnings: string[];
}

export function MarketplaceExplorer({
  items,
  selectedId,
  isLoading,
  isPaidLoading = false,
  hasError,
  sort,
  onSortChange,
  search,
  onSearchChange,
  onSelect,
  onPublish,
  onReload,
  sourceWarnings,
}: MarketplaceExplorerProps) {
  const explorerControls = (
    <div className={styles.explorerControls}>
      <select
        className={`lk-select lk-control-compact ${styles.sortSelect}`}
        value={sort}
        onChange={(e) => onSortChange(e.target.value as MarketSortId)}
        aria-label={uiText('components.sort.marketplace.98ec4f')}
      >
        {sortOptions.map((opt) => (
          <option key={opt.id} value={opt.id}>
            {opt.label}
          </option>
        ))}
      </select>
      <Button size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={onPublish} className={styles.publishButton}>
        {uiText('components.publish.9df643')}
      </Button>
    </div>
  );

  return (
    <ResourceExplorer
      title={uiText('console.catalog.d92b81')}
      icon="Market"
      count={items.length}
      search={search}
      onSearchChange={onSearchChange}
      searchPlaceholder={uiText('console.search.packages.bc7ebe')}
      controls={explorerControls}
      variant="editorial"
    >
      {isPaidLoading && (
        <div className={styles.catalogNoticeRow}>
          <InlineStatus icon="Refresh" compact role="status">
            {uiText('console.refreshing.paid.catalog.cac47d')}
          </InlineStatus>
        </div>
      )}
      {sourceWarnings.length > 0 && (
        <details className={styles.catalogNoticeRow}>
          <summary>
            <span role="status">{uiText('harness.implementation.catalogStatus', { count: sourceWarnings.length })}</span>
          </summary>
          {sourceWarnings.map((warning) => (
            <InlineStatus key={warning} tone="warning" compact>
              {warning}
            </InlineStatus>
          ))}
          {!hasError && (
            <Button size="sm" onClick={onReload} disabled={isLoading}>
              {uiText('console.retry.catalog.refresh.e8a149')}
            </Button>
          )}
        </details>
      )}
      {isLoading && (
        <div className={styles.catalogLoading}>
          <InlineStatus icon="Refresh" compact role="status">
            {uiText('console.loading.catalog.0cddb1')}
          </InlineStatus>
        </div>
      )}
      {hasError && (
        <EmptyState
          icon="Market"
          title={uiText('console.failed.to.load.4e6ebf')}
          description={uiText('console.could.not.load.the.marketplace.catalog.a2a2aa')}
          density="panel"
          tone="error"
          actions={[{ label: uiText('components.reload.3a7708'), variant: 'primary', onClick: onReload }]}
        />
      )}
      {!hasError &&
        items.map((item) => (
          <ResourceListItem
            key={item.id}
            id={item.id}
            name={item.title}
            description={`${kindLabel(item.type)} · ${item.sellerName?.trim() || 'Marketplace'} · ${item.downloadCount} inst.`}
            isActive={item.id === selectedId}
            onSelect={onSelect}
            icon={kindIcon(item.type)}
            badges={[
              ...(item.active ? [uiText('components.active.8263fd')] : item.installed ? [uiText('components.installed.256806')] : []),
              ...item.tags.slice(0, 1),
            ]}
            badge={
              item.active ? uiText('components.active.8263fd') : item.installed ? uiText('components.installed.256806') : (item.sourceLabel ?? item.tags[0])
            }
            variant="editorial"
          />
        ))}
      {!isLoading && !hasError && items.length === 0 && (
        <EmptyState
          icon="Market"
          title={search ? uiText('code.no.results.44deb7') : uiText('console.no.published.items.39f5ac')}
          description={search ? uiText('components.adjust.the.search.or.clear.the.filter.165b85') : uiText('console.publish.a.package.to.get.started.bc9beb')}
          density="panel"
          actions={[
            {
              label: uiText('components.publish.package.34b3e1'),
              variant: 'primary',
              onClick: onPublish,
            },
          ]}
        />
      )}
    </ResourceExplorer>
  );
}

// --- Column 3: Content Area ---

interface MarketplaceContentAreaProps {
  selectedItem: MarketItem | null;
  category: MarketCategory;
  isInstalling: boolean;
  installationNotice?: string | null;
  installError: string | null;
  onInstall: (item: MarketItem) => void;
  onRemove: (item: MarketItem) => void;
  onPreview: (item: MarketItem) => void;
  onPublish: () => void;
}

export function MarketplaceContentArea({
  selectedItem,
  category,
  isInstalling,
  installError,
  installationNotice,
  onInstall,
  onRemove,
  onPreview,
  onPublish,
}: MarketplaceContentAreaProps) {
  if (!selectedItem) {
    return (
      <ContentShell
        breadcrumbs={['Marketplace', categoryLabel(category)]}
        title="Marketplace"
        description={uiText('console.find.review.and.install.catalog.packages.4d183a')}
        icon="Market"
        variant="editorial"
      >
        {installationNotice && <p role="status">{installationNotice}</p>}
        <EmptyState
          icon="Market"
          title={uiText('console.no.package.selected.793fb2')}
          description={uiText('console.select.an.item.to.see.details.a.preview.and.8ceb99')}
          density="fill"
          actions={[
            {
              label: uiText('components.publish.package.34b3e1'),
              variant: 'primary',
              onClick: onPublish,
            },
          ]}
        />
      </ContentShell>
    );
  }

  return (
    <ContentShell
      breadcrumbs={['Marketplace', categoryLabel(category), selectedItem.title]}
      title={selectedItem.title}
      description={`${kindLabel(selectedItem.type)} · ${selectedItem.sellerName?.trim() || 'Marketplace'}`}
      icon={kindIcon(selectedItem.type)}
      variant="editorial"
      headerActions={
        selectedItem.installed && selectedItem.removalTarget && !selectedItem.versionChangeAvailable ? (
          <Button size="sm" leftIcon={<Icon name="Trash" size="sm" />} onClick={() => onRemove(selectedItem)} className={styles.dangerText}>
            {uiText('chat.remove.4bd4ea')}
          </Button>
        ) : (
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Icon name="Download" size="sm" />}
            onClick={() => onInstall(selectedItem)}
            disabled={
              isInstalling ||
              selectedItem.active === true ||
              (selectedItem.installed === true &&
                selectedItem.versionChangeAvailable !== true &&
                selectedItem.type !== 'theme' &&
                selectedItem.type !== 'iconTheme') ||
              selectedItem.installable === false
            }
          >
            {selectedItem.active
              ? uiText('components.active.8263fd')
              : selectedItem.versionChangeAvailable
                ? uiText('console.change.version.57374e')
                : selectedItem.installed
                  ? selectedItem.type === 'theme' || selectedItem.type === 'iconTheme'
                    ? uiText('components.apply.4ac3b3')
                    : uiText('components.installed.256806')
                  : uiText('components.install.ccb19c')}
          </Button>
        )
      }
    >
      {installationNotice && <p role="status">{installationNotice}</p>}
      <MarketplaceDetailPanel item={selectedItem} isInstalling={isInstalling} installError={installError} onPreview={onPreview} />
    </ContentShell>
  );
}

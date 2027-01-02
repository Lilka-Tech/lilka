import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ConfirmDialog } from '@/client/lilka/components/molecules/ConfirmDialog';
import { ProjectPickerDialog } from '@/client/lilka/components/molecules/ProjectPickerDialog';
import { ContextNav } from '@/client/lilka/components/shells/ContextNav';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { resolveApiRestOrigin } from '@/client/lilka/config';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { projectsHubPath } from '@/client/lilka/features/settings/settings-navigation';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import { MarketplaceCompactNavigation } from './MarketplaceCompactNavigation';
import { MarketplaceDetailPanel } from './MarketplaceDetailPanel';
import styles from './MarketplaceEditorial.module.css';
import { MarketplacePreviewDialog } from './MarketplacePreviewDialog';
import { MarketplacePublishDialog } from './MarketplacePublishDialog';
import { dispatchMarketInstall } from './marketInstall.handler';
import {
  buildMarketplaceNavGroups,
  countMarketplaceCategories,
  isAppearanceType,
  isMarketCategory,
  marketplaceTypeIcon as kindIcon,
  marketplaceTypeLabel as kindLabel,
} from './marketplaceTypes';
import {
  filterMarketItemsByCategory,
  filterMarketItemsByQuickFilter,
  filterMarketItemsBySearch,
  marketItemOrigin,
  marketplaceArtifactKey,
  mergeOpenVsxAppearanceItems,
  sortMarketItems,
  toGitMarketplaceItems,
  toOfficialHookPackItems,
  toOfficialTriggerPackItems,
  toOpenVsxAppearanceMarketItems,
} from './marketView.mappers';
import {
  beginLoginGatedPurchase,
  clearPendingMarketplaceInstall,
  consumeCancelledMarketplaceCheckout,
  installPaidMarketplaceTool,
  readPendingMarketplaceInstall,
} from './paidMarketplace.handler';
import type { ListingSummary, MarketCategory, MarketItem, MarketProjectOption, MarketQuickFilter, MarketScopeKind, MarketSortId } from './types';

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

const SORT_OPTIONS: ReadonlyArray<{ id: 'recent' | 'name'; label: string }> = [
  { id: 'recent', label: uiText('components.newest.23ea5d') },
  { id: 'name', label: uiText('marketplace.sort.name') },
];

const QUICK_FILTER_OPTIONS: ReadonlyArray<{ id: MarketQuickFilter; label: string }> = [
  { id: 'all', label: uiText('marketplace.filter.all') },
  { id: 'official', label: uiText('marketplace.filter.official') },
  { id: 'installed', label: uiText('marketplace.filter.installed') },
];

function collectMarketplaceIds(records: Array<{ marketplaceId?: unknown }> | undefined): Set<string> {
  return new Set((records ?? []).map((record) => record.marketplaceId).filter((value): value is string => typeof value === 'string' && value.length > 0));
}

function supportsUserScope(item: MarketItem): boolean {
  if (item.paidListingVersionId) return false;
  return (
    item.type === 'theme' ||
    item.type === 'iconTheme' ||
    item.type === 'skill' ||
    item.type === 'tool' ||
    item.type === 'toolPack' ||
    item.type === 'plugin' ||
    Boolean(item.officialHookPackSlug) ||
    Boolean(item.officialTriggerPackSlug)
  );
}

// --- Main Layout ---

export function MarketplaceLayout({ initialCategory }: { initialCategory?: string } = {}) {
  const { getAccessToken, isAuthenticated, isMockAuth } = useAuth();
  const navigate = useNavigate();
  const workspaceRef = useRef<HTMLDivElement>(null);

  const [category, setCategory] = useState<MarketCategory>(() => (isMarketCategory(initialCategory) ? initialCategory : 'discover'));
  useEffect(() => {
    if (isMarketCategory(initialCategory)) setCategory(initialCategory);
  }, [initialCategory]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [quickFilter, setQuickFilter] = useState<MarketQuickFilter>('all');
  const [sort, setSort] = useState<MarketSortId>('recent');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  useEffect(() => {
    const trimmed = search.trim();
    if (trimmed.length < 2) {
      setDebouncedSearch(trimmed);
      return;
    }
    const timer = window.setTimeout(() => setDebouncedSearch(trimmed), 250);
    return () => window.clearTimeout(timer);
  }, [search]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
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
  const [hookInstallAgent, setHookInstallAgent] = useState('');

  const utils = trpc.useUtils();
  const activeScope: MarketScopeKind = activeProjectId ? 'project' : 'user';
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
              origin: 'community' as const,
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
  const openVsxTypes: Array<'theme' | 'iconTheme'> = useMemo(() => ['iconTheme'], []);
  const openVsxEnabled =
    debouncedSearch.length >= 2 && quickFilter !== 'official' && quickFilter !== 'installed' && (category === 'discover' || category === 'iconTheme');
  const openVsxQuery = trpc.marketplaceCatalogRouter.searchOpenVsxAppearances.useQuery(
    {
      query: debouncedSearch,
      types: openVsxTypes,
      limit: 24,
    },
    {
      enabled: openVsxEnabled,
      staleTime: 60_000,
      retry: false,
    },
  );
  const downloadPackage = trpc.marketplaceCatalogRouter.downloadMarketplacePackage.useMutation();
  const installGitPlugin = trpc.marketplaceCatalogRouter.installGitPlugin.useMutation();
  const installDotAgentsHook = trpc.hookConfigurationRouter.writeDotAgentsHook.useMutation();
  const installHookBundle = trpc.hookConfigurationRouter.installHookBundle.useMutation();
  const installOfficialHookPack = trpc.hookConfigurationRouter.installOfficialHookPack.useMutation();
  const deleteOfficialHookPack = trpc.hookConfigurationRouter.deleteDotAgentsHookPack.useMutation();
  const officialHookPacksQuery = trpc.hookConfigurationRouter.listOfficialHookPacks.useQuery({ projectId: activeProjectId }, { staleTime: 30_000 });
  const installOfficialTriggerPack = trpc.triggerRouter.installOfficialTriggerPack.useMutation();
  const deleteOfficialTriggerPack = trpc.triggerRouter.deleteTriggerPack.useMutation();
  const officialTriggerPacksQuery = trpc.triggerRouter.listOfficialTriggerPacks.useQuery({ projectId: activeProjectId }, { staleTime: 30_000 });
  const agentsQuery = trpc.agentRouter.queryAgents.useQuery();
  const installationsQuery = trpc.marketplaceCatalogRouter.listMarketplaceInstallations.useQuery(undefined, { staleTime: 30_000 });
  const recordInstallation = trpc.marketplaceCatalogRouter.recordMarketplaceInstallation.useMutation();
  const forgetInstallation = trpc.marketplaceCatalogRouter.forgetMarketplaceInstallation.useMutation();

  const localThemesQuery = trpc.appearanceThemeRouter.queryAppearanceThemes.useQuery(undefined, { staleTime: 30_000 });
  const localIconsQuery = trpc.appearanceIconRouter.queryAppearanceIcons.useQuery(undefined, { staleTime: 30_000 });
  const activeThemeQuery = trpc.appearanceThemeRouter.queryActiveAppearanceTheme.useQuery(undefined, { staleTime: 30_000 });
  const activeIconQuery = trpc.appearanceIconRouter.queryActiveAppearanceIcon.useQuery(undefined, { staleTime: 30_000 });
  const projectsQuery = trpc.projectRouter.queryProjects.useQuery(undefined, { staleTime: 30_000 });
  const projects: MarketProjectOption[] = useMemo(
    () => (projectsQuery.data ?? []).map((project) => ({ id: project.id, name: project.name })),
    [projectsQuery.data],
  );
  const projectIds = useMemo(() => projects.map((project) => project.id), [projects]);

  const globalCustomToolsQuery = trpc.customToolRouter.list.useQuery({ projectId: null }, { staleTime: 30_000 });
  const customToolQueries = trpc.useQueries((t) => projectIds.map((projectId) => t.customToolRouter.list({ projectId }, { staleTime: 30_000 })));
  const officialPacksQuery = trpc.toolRouter.listOfficialPacks.useQuery({ projectId: activeProjectId }, { staleTime: 30_000 });
  const scopedToolsQuery = trpc.toolRouter.listScopedTools.useQuery({ projectId: activeProjectId }, { staleTime: 30_000 });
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
  const installOpenVsxAppearance = trpc.marketplaceCatalogRouter.installOpenVsxAppearance.useMutation({
    onSuccess: () => {
      invalidateLocalAppearance();
      setInstallError(null);
      setPreviewItem(null);
    },
    onError: (error) => {
      setInstallError(error.message ?? uiText('console.failed.to.install.the.marketplace.item.538231'));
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

  // --- Scope-aware local install state ---

  const localInstallState = useMemo(() => {
    const installedThemeMarketplaceIds = collectMarketplaceIds(localThemesQuery.data);
    const installedIconMarketplaceIds = collectMarketplaceIds(localIconsQuery.data);
    const removalTargets = new Map<string, MarketItem['removalTarget']>();
    const removalTargetsByScope: Record<MarketScopeKind, Map<string, MarketItem['removalTarget']>> = {
      user: new Map(),
      project: new Map(),
    };

    for (const [kind, records] of [
      ['theme', localThemesQuery.data],
      ['iconTheme', localIconsQuery.data],
    ] as const) {
      for (const record of records ?? []) {
        if (typeof record.marketplaceId === 'string' && typeof record.id === 'string') {
          removalTargets.set(`${kind}:${record.marketplaceId}`, { kind, id: record.id, marketplaceId: record.marketplaceId });
        }
      }
    }

    const installedArtifacts = new Set<string>();
    const installedArtifactsByScope: Record<MarketScopeKind, Set<string>> = {
      user: new Set(),
      project: new Set(),
    };

    for (const raw of installationsQuery.data ?? []) {
      const installation = raw as {
        catalog?: 'public' | 'paid';
        catalogId?: string;
        version?: string;
        digest?: string;
        projectScope?: string;
      };
      if (installation.catalog && installation.catalogId && installation.version) {
        const key = marketplaceArtifactKey(installation.catalog, installation.catalogId, installation.version, installation.digest);
        installedArtifacts.add(key);
        const scopeVal = installation.projectScope ?? 'personal';
        if (scopeVal === 'personal') {
          installedArtifactsByScope.user.add(key);
        } else if (activeProjectId && scopeVal === activeProjectId) {
          installedArtifactsByScope.project.add(key);
        }
      }
    }

    const installedOfficialPackSlugsByScope: Record<MarketScopeKind, Set<string>> = {
      user: new Set(),
      project: new Set(),
    };
    const officialPackRemovalTargets = new Map<string, MarketItem['removalTarget']>();
    for (const pack of officialPacksQuery.data ?? []) {
      if (pack.installedInUser) {
        installedOfficialPackSlugsByScope.user.add(pack.slug);
        const target: MarketItem['removalTarget'] = {
          kind: 'officialToolPack',
          packSlug: pack.slug,
          scope: 'user',
          projectId: null,
        };
        officialPackRemovalTargets.set(pack.slug, target);
        removalTargetsByScope.user.set(`officialToolPack:${pack.slug}`, target);
      }
    }
    if (activeProjectId) {
      for (const pack of scopedToolsQuery.data?.packs ?? []) {
        if (pack.scope === 'project') {
          installedOfficialPackSlugsByScope.project.add(pack.slug);
          removalTargetsByScope.project.set(`officialToolPack:${pack.slug}`, {
            kind: 'officialToolPack',
            packSlug: pack.slug,
            scope: 'project',
            projectId: activeProjectId,
          });
        }
      }
    }

    const installedToolArtifactsByScope: Record<MarketScopeKind, Set<string>> = {
      user: new Set(),
      project: new Set(),
    };
    const ingestCustomToolDataset = (rawResult: unknown, targetScope: MarketScopeKind) => {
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
          const key = marketplaceArtifactKey(catalog, listingId, record.version, typeof digest === 'string' ? digest : undefined);
          installedToolArtifactsByScope[targetScope].add(key);
          if (record.ref) {
            const target: MarketItem['removalTarget'] = {
              kind: (result?.packs ?? []).includes(record as never) ? 'toolPack' : 'tool',
              projectId: record.projectId ?? null,
              ref: record.ref,
            };
            removalTargets.set(key, target);
            removalTargetsByScope[targetScope].set(key, target);
          }
        }
      }
    };
    ingestCustomToolDataset(globalCustomToolsQuery.data, 'user');
    if (activeProjectId) {
      const idx = projectIds.indexOf(activeProjectId);
      if (idx >= 0) ingestCustomToolDataset(customToolQueries[idx]?.data, 'project');
    }

    const installedPluginCatalogRefsByScope: Record<MarketScopeKind, Set<string>> = {
      user: new Set(),
      project: new Set(),
    };
    for (const plugin of pluginsQuery.data ?? []) {
      if (plugin.provenance.startsWith('marketplace:')) {
        const catalogRef = plugin.provenance.slice('marketplace:'.length);
        const target: MarketItem['removalTarget'] = { kind: 'plugin', pluginId: plugin.id };
        if (plugin.scope === 'personal') {
          installedPluginCatalogRefsByScope.user.add(catalogRef);
          removalTargetsByScope.user.set(`plugin:${catalogRef}`, target);
        } else if (activeProjectId && plugin.projectId === activeProjectId) {
          installedPluginCatalogRefsByScope.project.add(catalogRef);
          removalTargetsByScope.project.set(`plugin:${catalogRef}`, target);
        }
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
      installedToolArtifacts: installedToolArtifactsByScope[activeScope],
      installedOfficialPackSlugs: installedOfficialPackSlugsByScope[activeScope],
      officialPackRemovalTargets,
      installedPluginCatalogRefs: installedPluginCatalogRefsByScope[activeScope],
      removalTargets,
      installedArtifacts,
      activeScope,
      installedArtifactsByScope,
      installedToolArtifactsByScope,
      installedOfficialPackSlugsByScope,
      installedPluginCatalogRefsByScope,
      removalTargetsByScope,
    };
  }, [
    activeIconQuery.data?.marketplaceId,
    activeProjectId,
    activeScope,
    activeThemeQuery.data?.marketplaceId,
    customToolQueries,
    globalCustomToolsQuery.data,
    installationsQuery.data,
    localIconsQuery.data,
    localThemesQuery.data,
    officialPacksQuery.data,
    pluginsQuery.data,
    projectIds,
    scopedToolsQuery.data,
  ]);

  const officialHookPackItems = useMemo(
    () => toOfficialHookPackItems(officialHookPacksQuery.data ?? [], activeProjectId ? { kind: 'project', projectId: activeProjectId } : { kind: 'user' }),
    [activeProjectId, officialHookPacksQuery.data],
  );

  const officialTriggerPackItems = useMemo(
    () =>
      toOfficialTriggerPackItems(officialTriggerPacksQuery.data ?? [], activeProjectId ? { kind: 'project', projectId: activeProjectId } : { kind: 'user' }),
    [activeProjectId, officialTriggerPacksQuery.data],
  );

  const allCatalogItems: MarketItem[] = useMemo(() => {
    const scopeKey = activeScope;
    const paidMapped = paidItems.map((item) => {
      const listingKey = marketplaceArtifactKey('paid', item.paidListingVersionId ?? '', item.marketplaceCatalogVersion ?? '', item.paidDigest);
      const refKey = marketplaceArtifactKey('paid', item.artifactRef ?? '', item.marketplaceCatalogVersion ?? '', item.paidDigest);
      const userInstalled =
        localInstallState.installedToolArtifactsByScope.user.has(listingKey) || localInstallState.installedArtifactsByScope.user.has(refKey);
      const projectInstalled =
        localInstallState.installedToolArtifactsByScope.project.has(listingKey) || localInstallState.installedArtifactsByScope.project.has(refKey);
      const installedScopes: MarketScopeKind[] = [];
      if (userInstalled) installedScopes.push('user');
      if (projectInstalled) installedScopes.push('project');
      const activeArtifacts = localInstallState.installedArtifactsByScope[scopeKey];
      return {
        ...item,
        installed: scopeKey === 'project' ? projectInstalled : userInstalled,
        installedScopes,
        versionChangeAvailable: [...activeArtifacts].some((key) => key.startsWith(`paid:${item.artifactRef ?? ''}@`) && key !== refKey),
        removalTarget: localInstallState.removalTargetsByScope[scopeKey].get(listingKey),
      };
    });

    const baseItems = [
      ...officialHookPackItems,
      ...officialTriggerPackItems,
      ...toGitMarketplaceItems(catalogQuery.data ?? [], localInstallState),
      ...paidMapped,
    ].filter((item) => item.type !== 'theme');
    if (search.trim().length < 2 || !openVsxQuery.data?.items?.length) {
      return baseItems;
    }
    const openVsxItems = toOpenVsxAppearanceMarketItems(openVsxQuery.data.items, localInstallState).filter((item) => item.type !== 'theme');
    return mergeOpenVsxAppearanceItems(baseItems, openVsxItems);
  }, [activeScope, catalogQuery.data, localInstallState, officialHookPackItems, officialTriggerPackItems, openVsxQuery.data?.items, paidItems, search]);

  const items: MarketItem[] = useMemo(() => {
    const byCategory = filterMarketItemsByCategory(allCatalogItems, category, activeScope);
    const byQuickFilter = filterMarketItemsByQuickFilter(byCategory, quickFilter, activeScope);
    const bySearch = filterMarketItemsBySearch(byQuickFilter, search);
    return sortMarketItems(bySearch, sort);
  }, [activeScope, allCatalogItems, category, quickFilter, search, sort]);

  // Auto-select first curated/visible item so Inspector is never a dead empty screen
  const effectiveSelectedId = useMemo(() => {
    if (selectedId && items.some((candidate) => candidate.id === selectedId)) return selectedId;
    return items[0]?.id ?? null;
  }, [items, selectedId]);

  const baseSelectedItem = useMemo(() => items.find((candidate) => candidate.id === effectiveSelectedId) ?? null, [effectiveSelectedId, items]);
  const openVsxPreviewTarget = useMemo(() => {
    if (previewItem?.openVsxId && previewItem.type === 'theme' && !previewItem.themePreviewTokens) return previewItem;
    if (baseSelectedItem?.openVsxId && baseSelectedItem.type === 'theme' && !baseSelectedItem.themePreviewTokens) return baseSelectedItem;
    return null;
  }, [baseSelectedItem, previewItem]);
  const openVsxThemePreviewQuery = trpc.marketplaceCatalogRouter.previewOpenVsxTheme.useQuery(
    {
      id: openVsxPreviewTarget?.openVsxId ?? '',
      version: openVsxPreviewTarget?.marketplaceCatalogVersion,
    },
    {
      enabled: Boolean(openVsxPreviewTarget?.openVsxId),
      staleTime: 5 * 60_000,
      retry: false,
    },
  );

  const selectedItem = useMemo(() => {
    const item = baseSelectedItem;
    if (!item) return null;
    if (item.openVsxId && item.type === 'theme' && !item.themePreviewTokens && openVsxThemePreviewQuery.data?.marketplaceId === item.openVsxId) {
      return {
        ...item,
        themePreviewTokens: openVsxThemePreviewQuery.data.tokens,
      };
    }
    if (!item.paidListingVersionId || paidDetail?.listingId !== item.paidListingVersionId) return item;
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
  }, [baseSelectedItem, openVsxThemePreviewQuery.data, paidDetail]);

  const effectivePreviewItem = useMemo(() => {
    if (!previewItem) return null;
    if (
      previewItem.openVsxId &&
      previewItem.type === 'theme' &&
      !previewItem.themePreviewTokens &&
      openVsxThemePreviewQuery.data?.marketplaceId === previewItem.openVsxId
    ) {
      return {
        ...previewItem,
        themePreviewTokens: openVsxThemePreviewQuery.data.tokens,
      };
    }
    return previewItem;
  }, [openVsxThemePreviewQuery.data, previewItem]);

  useEffect(() => {
    const item = items.find((candidate) => candidate.id === effectiveSelectedId);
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
  }, [apiOrigin, effectiveSelectedId, items]);

  // --- Catalog status ---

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
    ...(openVsxEnabled && (openVsxQuery.isError || openVsxQuery.data?.degraded)
      ? ['Open VSX search is temporarily unavailable; Lilka catalog items remain available.']
      : []),
    ...(revocationSourceState === 'degraded' ? [uiText('console.could.not.refresh.revocations.check.the.status.before.using.127ec3')] : []),
  ];
  const reloadCatalog = () => {
    setPaidSourceState('loading');
    setPaidReloadKey((value) => value + 1);
    void catalogQuery.refetch();
    if (openVsxEnabled) void openVsxQuery.refetch();
  };

  // --- Sidebar grouped navigation (zero counts omitted) ---

  const categoryCounts = useMemo(() => countMarketplaceCategories(allCatalogItems, activeScope), [activeScope, allCatalogItems]);
  const navGroups = useMemo(() => buildMarketplaceNavGroups(categoryCounts), [categoryCounts]);

  // --- Install & Removal handlers ---

  const handlePreview = (item: MarketItem) => {
    setInstallError(null);
    setPreviewItem(item);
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
                artifactType: marketItem.type === 'triggerPack' ? 'toolPack' : marketItem.type,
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
      installOpenVsxAppearance: (input) => installOpenVsxAppearance.mutateAsync(input),
      installGitPlugin: (input) => installGitPlugin.mutateAsync(input),
      installDotAgentsHook: (input) => installDotAgentsHook.mutateAsync(input),
      installHookBundle: (input) => installHookBundle.mutateAsync(input),
      installOfficialHookPack: (input) => installOfficialHookPack.mutateAsync(input),
      installOfficialTriggerPack: (input) => installOfficialTriggerPack.mutateAsync(input),
      agentName: hookInstallAgent || undefined,
      installOfficialPack: (input) => installOfficialPack.mutateAsync(input),
      saveTool: (input) => saveMarketplaceTool.mutateAsync(input as never),
      savePack: (input) => saveMarketplacePack.mutateAsync(input as never),
      projectId: projectId ?? null,
    })
      .then(async (result) => {
        if (
          !marketItem.openVsxId &&
          !marketItem.officialPackSlug &&
          !marketItem.officialHookPackSlug &&
          !marketItem.officialTriggerPackSlug &&
          marketItem.marketplaceCatalogId &&
          marketItem.marketplaceCatalogVersion &&
          marketItem.type !== 'agent' &&
          marketItem.type !== 'line' &&
          marketItem.type !== 'skill' &&
          marketItem.type !== 'triggerPack'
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
        if (marketItem.type === 'triggerPack') {
          void utils.triggerRouter.listOfficialTriggerPacks.invalidate();
          void utils.triggerRouter.listTriggerPacks.invalidate();
          if (projectId) void utils.triggerRouter.queryTriggers.invalidate({ projectId });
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

  const handleInstall = (item: ListingSummary) => {
    setInstallError(null);
    const marketItem = item as MarketItem;
    if (installingItemId && installingItemId !== marketItem.id) return;

    if (isAppearanceType(marketItem.type)) {
      executeInstall(marketItem);
      return;
    }

    // If a project scope is explicitly active, install straight into that project
    if (activeProjectId) {
      executeInstall(marketItem, activeProjectId);
      return;
    }

    // User scope (~/.agents/) is active: install directly when supported, or ask for a project when project-scoped
    if (supportsUserScope(marketItem)) {
      executeInstall(marketItem, null);
      return;
    }

    setPendingInstallItem(marketItem);
  };

  const handleProjectPickerSelect = (projectId: string) => {
    if (!pendingInstallItem) return;
    setActiveProjectId(projectId);
    executeInstall(pendingInstallItem, projectId);
  };

  const handleProjectPickerSelectGlobal = () => {
    if (!pendingInstallItem) return;
    setActiveProjectId(null);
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
      else if (target.kind === 'officialTriggerPack')
        await deleteOfficialTriggerPack.mutateAsync({ packSlug: target.packSlug, scope: target.scope, projectId: target.projectId ?? null });
      else if (target.kind === 'toolPack') await removeMarketplacePack.mutateAsync({ projectId: target.projectId ?? null, packRef: target.ref, force: false });
      else await removeMarketplaceTool.mutateAsync({ projectId: target.projectId ?? null, toolRef: target.ref, force: false });
      if (
        target.kind !== 'officialToolPack' &&
        target.kind !== 'officialHookPack' &&
        target.kind !== 'officialTriggerPack' &&
        pendingRemoval?.marketplaceCatalogId
      ) {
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
        utils.triggerRouter.listOfficialTriggerPacks.invalidate(),
        utils.triggerRouter.listTriggerPacks.invalidate(),
        utils.toolRouter.listScopedTools.invalidate(),
        utils.toolRouter.queryTools.invalidate(),
        utils.toolGroupRouter.queryToolGroups.invalidate(),
        utils.marketplaceCatalogRouter.listMarketplaceInstallations.invalidate(),
      ]);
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
    if (!isCheckoutSuccess && !isAuthenticated && !isMockAuth) return;

    const item = paidItems.find((candidate) => candidate.paidListingVersionId === pending.listingId);
    if (!item) return;

    if (isCheckoutSuccess) {
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete('marketplaceCheckout');
      window.history.replaceState({}, '', cleanUrl);
    } else {
      clearPendingMarketplaceInstall();
    }
    executeInstall(item, pending.projectId);
  }, [paidItems, installingItemId, isAuthenticated, isMockAuth]);

  const isInstalling =
    installingItemId !== null ||
    saveAppearanceTheme.isPending ||
    saveAppearanceIcon.isPending ||
    installOpenVsxAppearance.isPending ||
    saveRemoteSkill.isPending ||
    installCatalogSkill.isPending ||
    installOfficialPack.isPending ||
    installOfficialHookPack.isPending ||
    installOfficialTriggerPack.isPending ||
    importPackage.isPending;

  const isAppearanceCategory = category === 'theme' || category === 'iconTheme';
  const selectCategory = (id: string) => {
    if (!isMarketCategory(id)) return;
    setCategory(id);
    setSelectedId(null);
    setMobileDetailOpen(false);
    setInstallError(null);
  };

  return (
    <div
      ref={workspaceRef}
      className={styles.workspace}
      data-marketplace-selection={selectedItem ? 'true' : 'false'}
      data-marketplace-mobile-detail={mobileDetailOpen ? 'true' : 'false'}
    >
      <WorkspaceShell responsiveCss="" surface="marketplace">
        <MarketplaceCompactNavigation
          groups={navGroups}
          category={category}
          selected={mobileDetailOpen && Boolean(selectedItem)}
          onCategoryChange={selectCategory}
          onBack={() => {
            setMobileDetailOpen(false);
            requestAnimationFrame(() => workspaceRef.current?.querySelector<HTMLInputElement>('[data-marketplace-search]')?.focus());
          }}
          notice={installationNotice}
          error={installError}
          busy={isInstalling}
        />

        <ContextNav
          groups={navGroups}
          activeId={category}
          onSelect={selectCategory}
          ariaLabel={uiText('components.marketplace.categories.d34a5b')}
          variant="explorer"
        />

        <div className={styles.mainStage}>
          <MarketplaceTopBar
            search={search}
            onSearchChange={setSearch}
            quickFilter={quickFilter}
            onQuickFilterChange={setQuickFilter}
            sort={sort}
            onSortChange={setSort}
            activeProjectId={activeProjectId}
            onScopeChange={setActiveProjectId}
            projects={projects}
            showScopeSelector={!isAppearanceCategory}
            onPublish={() => setPublishOpen(true)}
          />

          {/* 2-Zone Body: Compact Catalog List (left) + Inspector (right) */}
          <div className={styles.twoZoneBody}>
            <MarketplaceExplorer
              items={items}
              selectedId={effectiveSelectedId}
              category={category}
              quickFilter={quickFilter}
              isLoading={isLoading}
              isPaidLoading={paidSourceState === 'loading'}
              isOpenVsxLoading={openVsxEnabled && openVsxQuery.isFetching}
              hasError={hasBlockingLoadError}
              search={search}
              onSelect={(id) => {
                setSelectedId(id);
                setMobileDetailOpen(true);
                setInstallError(null);
              }}
              onClearFilters={() => {
                setSearch('');
                setQuickFilter('all');
              }}
              onBrowseDiscover={() => selectCategory('discover')}
              onOpenConsoleMcp={() => navigate(projectsHubPath('console', 'mcp'))}
              onReload={reloadCatalog}
              sourceWarnings={sourceWarnings}
            />

            <MarketplaceContentArea
              installationNotice={installationNotice}
              selectedItem={selectedItem}
              category={category}
              isInstalling={isInstalling}
              installError={installError}
              activeScope={activeScope}
              activeProjectId={activeProjectId}
              projects={projects}
              onScopeChange={setActiveProjectId}
              hookInstallAgent={hookInstallAgent}
              onHookInstallAgentChange={setHookInstallAgent}
              agents={agentsQuery.data ?? []}
              onInstall={handleInstall}
              onRemove={setPendingRemoval}
              onPreview={handlePreview}
            />
          </div>
        </div>

        {/* Dialogs */}
        {publishOpen && <MarketplacePublishDialog onClose={() => setPublishOpen(false)} onPublished={() => undefined} />}
        {effectivePreviewItem && (
          <MarketplacePreviewDialog
            item={effectivePreviewItem}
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
            allowGlobal={supportsUserScope(pendingInstallItem)}
            globalLabel={
              pendingInstallItem.type === 'plugin'
                ? 'Global (~/.agents/plugins)'
                : pendingInstallItem.type === 'hook'
                  ? 'Global (~/.agents/hooks)'
                  : 'Global (~/.agents/tools)'
            }
            globalDescription={uiText('marketplace.scope.precedence')}
            onSelectGlobal={handleProjectPickerSelectGlobal}
            onSelect={handleProjectPickerSelect}
            onClose={() => setPendingInstallItem(null)}
            isPending={Boolean(installingItemId)}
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
            deleteOfficialTriggerPack.isPending ||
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

// --- Top Bar ---

export interface MarketplaceTopBarProps {
  search: string;
  onSearchChange: (value: string) => void;
  quickFilter: MarketQuickFilter;
  onQuickFilterChange: (filter: MarketQuickFilter) => void;
  sort: MarketSortId;
  onSortChange: (sort: MarketSortId) => void;
  activeProjectId: string | null;
  onScopeChange: (projectId: string | null) => void;
  projects: readonly MarketProjectOption[];
  showScopeSelector?: boolean;
  onPublish: () => void;
}

export function MarketplaceTopBar({
  search,
  onSearchChange,
  quickFilter,
  onQuickFilterChange,
  sort,
  onSortChange,
  activeProjectId,
  onScopeChange,
  projects,
  showScopeSelector = true,
  onPublish,
}: MarketplaceTopBarProps) {
  return (
    <header className={styles.topBar}>
      <div className={styles.searchField}>
        <span className={styles.searchIcon} aria-hidden="true">
          <Icon name="Search" size="sm" />
        </span>
        <input
          type="search"
          data-marketplace-search
          className={styles.searchInput}
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder={uiText('marketplace.searchPlaceholder')}
          aria-label={uiText('marketplace.searchPlaceholder')}
        />
      </div>

      <fieldset className={styles.quickFilters} aria-label={uiText('marketplace.filter.label')}>
        {QUICK_FILTER_OPTIONS.map((opt) => {
          const isActive = quickFilter === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => onQuickFilterChange(opt.id)}
              className={`${styles.quickFilterButton}${isActive ? ` ${styles.quickFilterButtonActive}` : ''}`}
            >
              {opt.label}
            </button>
          );
        })}
      </fieldset>

      <div className={styles.topBarRight}>
        {showScopeSelector && (
          <select
            className={`lk-select lk-control-compact ${styles.compactSelect} ${styles.scopeSelect}`}
            value={activeProjectId ?? '__user__'}
            onChange={(event) => onScopeChange(event.target.value === '__user__' ? null : event.target.value)}
            aria-label={uiText('marketplace.scope.label')}
          >
            <option value="__user__">{uiText('marketplace.scope.user')}</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {uiText('marketplace.scope.project', { name: project.name })}
              </option>
            ))}
          </select>
        )}

        <select
          className={`lk-select lk-control-compact ${styles.compactSelect}`}
          value={sort === 'name' ? 'name' : 'recent'}
          onChange={(event) => onSortChange(event.target.value as MarketSortId)}
          aria-label={uiText('components.sort.marketplace.98ec4f')}
        >
          {SORT_OPTIONS.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {opt.label}
            </option>
          ))}
        </select>

        <Button variant="ghost" size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={onPublish} className={styles.publishButton}>
          {uiText('components.publish.9df643')}
        </Button>
      </div>
    </header>
  );
}

// --- Zone 1 (Left): Compact Catalog List ---

export interface MarketplaceExplorerProps {
  items: MarketItem[];
  selectedId: string | null;
  category?: MarketCategory;
  quickFilter?: MarketQuickFilter;
  isLoading: boolean;
  isPaidLoading?: boolean;
  isOpenVsxLoading?: boolean;
  hasError: boolean;
  search: string;
  onSelect: (id: string) => void;
  onClearFilters?: () => void;
  onBrowseDiscover?: () => void;
  onOpenConsoleMcp?: () => void;
  onReload: () => void;
  sourceWarnings: string[];
}

export function MarketplaceExplorer({
  items,
  selectedId,
  category = 'discover',
  quickFilter = 'all',
  isLoading,
  isPaidLoading = false,
  isOpenVsxLoading = false,
  hasError,
  search,
  onSelect,
  onClearFilters,
  onBrowseDiscover,
  onOpenConsoleMcp,
  onReload,
  sourceWarnings,
}: MarketplaceExplorerProps) {
  const hasFilters = Boolean(search.trim()) || quickFilter !== 'all';

  return (
    <section className={styles.catalogZone} data-resource-explorer aria-label={uiText('marketplace.list.ariaLabel')}>
      {isPaidLoading && (
        <div className={styles.catalogNoticeRow}>
          <InlineStatus icon="Refresh" compact role="status">
            {uiText('console.refreshing.paid.catalog.cac47d')}
          </InlineStatus>
        </div>
      )}

      {isOpenVsxLoading && (
        <div className={styles.catalogNoticeRow}>
          <InlineStatus icon="Refresh" compact role="status">
            Open VSX…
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

      {!hasError && items.length > 0 && (
        <div className={styles.catalogList}>
          {items.map((item) => {
            const isSelected = item.id === selectedId;
            const origin = marketItemOrigin(item);
            const originLabel = origin === 'official' ? uiText('marketplace.origin.official') : uiText('marketplace.origin.community');
            const statusText = item.active ? uiText('components.active.8263fd') : item.installed ? uiText('components.installed.256806') : null;

            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelect(item.id)}
                className={`${styles.catalogItem}${isSelected ? ` ${styles.catalogItemActive}` : ''}`}
              >
                <span className={styles.catalogItemIcon} aria-hidden="true">
                  <Icon name={kindIcon(item.type)} size="sm" />
                </span>
                <span className={styles.catalogItemBody}>
                  <span className={styles.catalogItemHead}>
                    <span className={styles.catalogItemTitle} title={item.title}>
                      {item.title}
                    </span>
                    {statusText && <span className={styles.catalogItemStatus}>{statusText}</span>}
                  </span>
                  <span className={styles.catalogItemMeta}>
                    <span>{kindLabel(item.type)}</span>
                    <span className={styles.catalogItemMetaSep} aria-hidden="true">
                      ·
                    </span>
                    <span>{item.openVsxId ? 'Open VSX' : originLabel}</span>
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      {!isLoading && !hasError && items.length === 0 && (
        <div className={styles.catalogEmpty}>
          <h3 className={styles.catalogEmptyTitle}>
            {hasFilters
              ? uiText('marketplace.empty.filteredTitle')
              : category === 'installed'
                ? uiText('marketplace.empty.installedTitle')
                : category === 'mcp'
                  ? uiText('marketplace.empty.mcpTitle')
                  : uiText('marketplace.empty.categoryTitle')}
          </h3>
          <p className={styles.catalogEmptyDescription}>
            {hasFilters
              ? uiText('marketplace.empty.filteredDescription')
              : category === 'installed'
                ? uiText('marketplace.empty.installedDescription')
                : category === 'mcp'
                  ? uiText('marketplace.empty.mcpDescription')
                  : uiText('marketplace.empty.categoryDescription')}
          </p>
          {hasFilters && onClearFilters && (
            <Button size="sm" variant="ghost" onClick={onClearFilters}>
              {uiText('marketplace.empty.clearFilters')}
            </Button>
          )}
          {!hasFilters && category === 'installed' && onBrowseDiscover && (
            <Button size="sm" variant="ghost" onClick={onBrowseDiscover}>
              {uiText('marketplace.empty.browseDiscover')}
            </Button>
          )}
          {!hasFilters && category === 'mcp' && onOpenConsoleMcp && (
            <Button size="sm" variant="ghost" onClick={onOpenConsoleMcp}>
              {uiText('marketplace.empty.openConsoleMcp')}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

// --- Zone 2 (Right): Inspector Area ---

export interface MarketplaceContentAreaProps {
  selectedItem: MarketItem | null;
  category: MarketCategory;
  isInstalling: boolean;
  installationNotice?: string | null;
  installError: string | null;
  activeScope?: MarketScopeKind;
  activeProjectId?: string | null;
  projects?: readonly MarketProjectOption[];
  onScopeChange?: (projectId: string | null) => void;
  hookInstallAgent?: string;
  onHookInstallAgentChange?: (agentName: string) => void;
  agents?: ReadonlyArray<{ id: string; name: string }>;
  onInstall: (item: MarketItem) => void;
  onRemove: (item: MarketItem) => void;
  onPreview: (item: MarketItem) => void;
}

export function MarketplaceContentArea({
  selectedItem,
  category,
  isInstalling,
  installError,
  installationNotice,
  activeScope = 'user',
  activeProjectId = null,
  projects = [],
  onScopeChange,
  hookInstallAgent = '',
  onHookInstallAgentChange,
  agents = [],
  onInstall,
  onRemove,
  onPreview,
}: MarketplaceContentAreaProps) {
  return (
    <section className={styles.inspectorZone} aria-label={uiText('marketplace.inspector.ariaLabel')}>
      <div className={styles.inspectorInner}>
        {installationNotice && (
          <p role="status" className={styles.noticeBanner}>
            {installationNotice}
          </p>
        )}

        {selectedItem ? (
          <MarketplaceDetailPanel
            item={selectedItem}
            isInstalling={isInstalling}
            installError={installError}
            onPreview={onPreview}
            onInstall={onInstall}
            onRemove={onRemove}
            activeScope={activeScope}
            activeProjectId={activeProjectId}
            projects={projects}
            onScopeChange={onScopeChange}
            hookInstallAgent={hookInstallAgent}
            onHookInstallAgentChange={onHookInstallAgentChange}
            agents={agents}
          />
        ) : (
          <div className={styles.inspectorEmpty}>
            <h3 className={styles.catalogEmptyTitle}>
              {category === 'installed'
                ? uiText('marketplace.empty.installedTitle')
                : category === 'mcp'
                  ? uiText('marketplace.empty.mcpTitle')
                  : uiText('marketplace.empty.filteredTitle')}
            </h3>
            <p className={styles.catalogEmptyDescription}>
              {category === 'installed'
                ? uiText('marketplace.empty.installedDescription')
                : category === 'mcp'
                  ? uiText('marketplace.empty.mcpDescription')
                  : uiText('marketplace.empty.filteredDescription')}
            </p>
          </div>
        )}
      </div>
    </section>
  );
}

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ProjectPickerDialog } from '@/client/lilka/components/molecules/ProjectPickerDialog';
import { ContentShell } from '@/client/lilka/components/shells/ContentShell';
import { ContextNav, type ContextNavItem } from '@/client/lilka/components/shells/ContextNav';
import { ResourceExplorer, ResourceListItem } from '@/client/lilka/components/shells/ResourceExplorer';
import { WorkspaceShell } from '@/client/lilka/components/shells/WorkspaceShell';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { resolveApiRestOrigin } from '@/client/lilka/config';
import { useAuth } from '@/client/lilka/contexts/AuthContext';
import { trpc } from '@/client/lilka/service';
import { MarketplaceDetailPanel } from './MarketplaceDetailPanel';
import styles from './MarketplaceEditorial.module.css';
import { MarketplacePreviewDialog } from './MarketplacePreviewDialog';
import { MarketplacePublishDialog } from './MarketplacePublishDialog';
import { dispatchMarketInstall } from './marketInstall.handler';
import { filterMarketItemsByTab, sortMarketItems, toGitMarketplaceItems } from './marketView.mappers';
import { installPaidMarketplaceTool } from './paidMarketplace.handler';
import type { ListingSummary, MarketFilterId, MarketItem, MarketSortId } from './types';

// --- Category definitions for Column 1 ---

type MarketCategory = 'discover' | 'agent' | 'agency' | 'skill' | 'tool' | 'toolPack' | 'theme' | 'iconTheme' | 'installed' | 'published' | 'cloud';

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
};

const MARKET_CATEGORIES: ContextNavItem[] = [
  { id: 'discover', label: 'Descobrir', icon: 'Search' },
  { id: 'agent', label: 'Agentes', icon: 'Agents' },
  { id: 'agency', label: 'Agências', icon: 'Agency' },
  { id: 'skill', label: 'Skills', icon: 'Sparkles' },
  { id: 'tool', label: 'Tools', icon: 'Tool' },
  { id: 'toolPack', label: 'Tool packs', icon: 'Package' },
  { id: 'theme', label: 'Temas', icon: 'Settings' },
  { id: 'iconTheme', label: 'Ícones', icon: 'Image' },
  { id: 'installed', label: 'Instalados', icon: 'Check' },
  { id: 'published', label: 'Publicados', icon: 'Globe' },
  { id: 'cloud', label: 'Cloud', icon: 'Globe' },
];

// --- Sort options ---

const sortOptions: { id: MarketSortId; label: string }[] = [
  { id: 'recent', label: 'Mais recentes' },
  { id: 'trending', label: 'Em alta' },
  { id: 'famous', label: 'Mais famosos' },
];

// --- Helpers ---

function collectMarketplaceIds(records: Array<{ marketplaceId?: unknown }> | undefined): Set<string> {
  return new Set((records ?? []).map((record) => record.marketplaceId).filter((value): value is string => typeof value === 'string' && value.length > 0));
}

function categoryToFilter(category: MarketCategory): MarketFilterId {
  if (category === 'discover' || category === 'installed' || category === 'published' || category === 'cloud') return 'all';
  return category;
}

function categoryLabel(category: MarketCategory): string {
  const found = MARKET_CATEGORIES.find((c) => c.id === category);
  return found?.label ?? 'Marketplace';
}

function kindLabel(kind: MarketItem['type']): string {
  if (kind === 'agency') return 'agência';
  if (kind === 'agent') return 'agente';
  if (kind === 'skill') return 'skill';
  if (kind === 'tool') return 'tool';
  if (kind === 'toolPack') return 'tool pack';
  if (kind === 'theme') return 'tema';
  return 'ícones';
}

function kindIcon(kind: MarketItem['type']): string {
  if (kind === 'agency') return 'Agency';
  if (kind === 'agent') return 'Agents';
  if (kind === 'skill') return 'Sparkles';
  if (kind === 'tool') return 'Tool';
  if (kind === 'toolPack') return 'Package';
  if (kind === 'theme') return 'Settings';
  return 'File';
}

// --- Main layout component ---

export function MarketplaceLayout() {
  const navigate = useNavigate();
  const { getAccessToken } = useAuth();
  const [category, setCategory] = useState<MarketCategory>('discover');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sort, setSort] = useState<MarketSortId>('recent');
  const [search, setSearch] = useState('');
  const [publishOpen, setPublishOpen] = useState(false);
  const [previewItem, setPreviewItem] = useState<MarketItem | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);
  const [installingItemId, setInstallingItemId] = useState<string | null>(null);
  const [pendingInstallItem, setPendingInstallItem] = useState<MarketItem | null>(null);
  const [paidItems, setPaidItems] = useState<MarketItem[]>([]);

  const utils = trpc.useUtils();
  const filter = categoryToFilter(category);
  const apiOrigin = useMemo(() => resolveApiRestOrigin(), []);
  const marketplaceRequest = useCallback(
    async (path: string, init?: RequestInit) => {
      const token = await getAccessToken();
      if (!token) throw new Error('Faça login para comprar ou instalar packages pagos.');
      const tenantId = localStorage.getItem('lilka:active-tenant-id');
      if (!tenantId) throw new Error('Selecione um tenant antes de continuar.');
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
      if (!response.ok) throw new Error(body?.message ?? 'Falha na API do Marketplace.');
      return body;
    },
    [apiOrigin, getAccessToken],
  );

  useEffect(() => {
    const controller = new AbortController();
    void fetch(`${apiOrigin}/v1/marketplace/listings?limit=200`, {
      signal: controller.signal,
    })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('paid catalog unavailable'))))
      .then((rows: PaidListingRow[]) =>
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
              description: String(row.support?.description ?? `Package pago ${row.version}`),
              tags: ['paid', row.artifactType],
              price: row.priceMinor,
              currency: row.currency,
              status: row.status,
              downloadCount: 0,
              createdAt: row.publishedAt,
              publishedAt: row.publishedAt,
              paidListingVersionId: row.id,
              paidDigest: row.digest,
              sourceLabel: 'Lilka Marketplace · pago',
              installable: true,
            })),
        ),
      )
      .catch((error) => {
        if (!(error instanceof DOMException && error.name === 'AbortError')) console.warn('Paid Marketplace catalog is unavailable', error);
      });
    return () => controller.abort();
  }, [apiOrigin]);

  const catalogQuery = trpc.marketplaceCatalogRouter.browseMarketplaceCatalog.useQuery(
    {
      query: search.trim(),
      types: filter === 'all' ? undefined : [filter],
      limit: 200,
    },
    { staleTime: 45_000 },
  );
  const downloadPackage = trpc.marketplaceCatalogRouter.downloadMarketplacePackage.useMutation();
  const installGitPlugin = trpc.marketplaceCatalogRouter.installGitPlugin.useMutation();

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
      setInstallError(error.message ?? 'Erro ao salvar tema localmente.');
    },
  });
  const saveAppearanceIcon = trpc.appearanceIconRouter.saveAppearanceIcon.useMutation({
    onSuccess: () => {
      invalidateLocalAppearance();
      setInstallError(null);
      setPreviewItem(null);
    },
    onError: (error) => {
      setInstallError(error.message ?? 'Erro ao salvar ícones localmente.');
    },
  });

  const saveRemoteSkill = trpc.skillRouter.saveRemoteSkill.useMutation({
    onSuccess: () => {
      void utils.skillRouter.querySkills.invalidate();
      setInstallError(null);
      setPreviewItem(null);
    },
    onError: (error) => {
      setInstallError(error.message ?? 'Erro ao salvar skill localmente.');
    },
  });
  const installCatalogSkill = trpc.skillRouter.installCatalogSkill.useMutation({
    onSuccess: () => {
      void utils.skillRouter.querySkills.invalidate();
      setInstallError(null);
      setPreviewItem(null);
    },
    onError: (error) => {
      setInstallError(error.message ?? 'Erro ao instalar skill do catálogo público.');
    },
  });

  const importPackage = trpc.agencyRouter.importMarketplacePackage.useMutation({
    onSuccess: () => {
      void utils.agentRouter.queryAgents.invalidate();
      void utils.agencyRouter.queryAgencies.invalidate();
      setInstallError(null);
      setPreviewItem(null);
    },
    onError: (error) => {
      setInstallError(error.message ?? 'Erro ao importar pacote do marketplace.');
    },
  });
  const saveMarketplaceTool = trpc.customToolRouter.saveTool.useMutation();
  const saveMarketplacePack = trpc.customToolRouter.savePack.useMutation();
  const applyToolRevocations = trpc.customToolRouter.applyRevocations.useMutation();
  const applyRevocations = applyToolRevocations.mutateAsync;

  useEffect(() => {
    const controller = new AbortController();
    void fetch(`${apiOrigin}/v1/marketplace/revocations`, {
      signal: controller.signal,
    })
      .then(async (response) => {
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
      .then((revocations) => applyRevocations({ revocations }))
      .then(({ suspended }) => {
        if (suspended) void utils.customToolRouter.list.invalidate();
      })
      .catch((error) => {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        console.warn('Marketplace revocation refresh is unavailable', error);
      });
    return () => controller.abort();
  }, [apiOrigin, applyRevocations, utils.customToolRouter.list]);

  const localInstallState = useMemo(() => {
    const installedThemeMarketplaceIds = collectMarketplaceIds(localThemesQuery.data);
    const installedIconMarketplaceIds = collectMarketplaceIds(localIconsQuery.data);
    return {
      installedSkillRefs: new Set<string>(),
      installedThemeMarketplaceIds,
      installedIconMarketplaceIds,
      activeThemeMarketplaceId:
        typeof activeThemeQuery.data?.marketplaceId === 'string' && activeThemeQuery.data.marketplaceId.length > 0 ? activeThemeQuery.data.marketplaceId : null,
      activeIconMarketplaceId:
        typeof activeIconQuery.data?.marketplaceId === 'string' && activeIconQuery.data.marketplaceId.length > 0 ? activeIconQuery.data.marketplaceId : null,
    };
  }, [activeIconQuery.data?.marketplaceId, activeThemeQuery.data?.marketplaceId, localIconsQuery.data, localThemesQuery.data]);

  const items: MarketItem[] = useMemo(() => {
    const allItems = sortMarketItems(
      filterMarketItemsByTab([...toGitMarketplaceItems(catalogQuery.data ?? [], localInstallState), ...paidItems], filter),
      sort,
    );

    // Apply category-specific secondary filtering
    if (category === 'installed') return allItems.filter((i) => i.installed || i.active);
    if (category === 'published') return allItems.filter((i) => i.sellerId !== null);
    return allItems;
  }, [catalogQuery.data, category, filter, localInstallState, paidItems, sort]);

  const selectedItem = useMemo(() => items.find((i) => i.id === selectedId) ?? null, [items, selectedId]);

  // --- Catalog query status ---

  const isLoading = catalogQuery.isLoading;
  const hasBlockingLoadError = catalogQuery.isError;
  const reloadCatalog = () => void catalogQuery.refetch();

  // --- Counts for categories ---

  const categoryCounts = useMemo(() => {
    const allItems = [...toGitMarketplaceItems(catalogQuery.data ?? [], localInstallState), ...paidItems];

    return {
      discover: allItems.length,
      agent: allItems.filter((i) => i.type === 'agent').length,
      agency: allItems.filter((i) => i.type === 'agency').length,
      skill: allItems.filter((i) => i.type === 'skill').length,
      theme: allItems.filter((i) => i.type === 'theme').length,
      iconTheme: allItems.filter((i) => i.type === 'iconTheme').length,
      installed: allItems.filter((i) => i.installed || i.active).length,
      published: allItems.filter((i) => i.sellerId !== null).length,
      cloud: 0,
    } as Record<MarketCategory, number>;
  }, [catalogQuery.data, localInstallState, paidItems]);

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
      (marketItem.type === 'agent' || marketItem.type === 'agency' || marketItem.type === 'tool' || marketItem.type === 'toolPack') &&
      (marketItem.marketplaceCatalogId || marketItem.paidListingVersionId)
    ) {
      setPendingInstallItem(marketItem);
      return;
    }

    executeInstall(marketItem);
  };

  const executeInstall = (marketItem: MarketItem, projectId?: string) => {
    setInstallingItemId(marketItem.id);
    if (marketItem.paidListingVersionId) {
      if (!projectId) {
        setInstallError('Selecione um projeto para instalar esta tool paga.');
        setInstallingItemId(null);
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
      importPackage: (input) => importPackage.mutateAsync({ packageJson: input, projectId }),
      installCatalogSkill: (input) => installCatalogSkill.mutateAsync(input),
      downloadPackage: (input) => downloadPackage.mutateAsync(input),
      installGitPlugin: (input) => installGitPlugin.mutateAsync(input),
      saveTool: (input) => saveMarketplaceTool.mutateAsync(input as never),
      savePack: (input) => saveMarketplacePack.mutateAsync(input as never),
      projectId,
    })
      .then(() => {
        if (marketItem.type === 'theme' || marketItem.type === 'iconTheme') invalidateLocalAppearance();
        if (marketItem.type === 'skill') void utils.skillRouter.querySkills.invalidate();
        if (marketItem.type === 'agent' || marketItem.type === 'agency') {
          void utils.agentRouter.queryAgents.invalidate();
          void utils.agencyRouter.queryAgencies.invalidate();
          void utils.projectRouter.queryProjects.invalidate();
        }
        if ((marketItem.type === 'tool' || marketItem.type === 'toolPack') && projectId) void utils.customToolRouter.list.invalidate({ projectId });
        if (marketItem.type === 'plugin') void utils.pluginRouter.listPlugins.invalidate();
      })
      .catch((error) => {
        setInstallError(error instanceof Error ? error.message : 'Erro ao instalar item do marketplace.');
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

  // biome-ignore lint/correctness/useExhaustiveDependencies: checkout resume is intentionally one-shot for the returned listing.
  useEffect(() => {
    if (new URL(window.location.href).searchParams.get('marketplaceCheckout') !== 'success') return;
    const raw = localStorage.getItem('lilka:pending-marketplace-install');
    if (!raw) return;
    try {
      const pending = JSON.parse(raw) as {
        listingId: string;
        projectId: string;
      };
      const item = paidItems.find((candidate) => candidate.paidListingVersionId === pending.listingId);
      if (!item || installingItemId) return;
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete('marketplaceCheckout');
      window.history.replaceState({}, '', cleanUrl);
      executeInstall(item, pending.projectId);
    } catch {
      localStorage.removeItem('lilka:pending-marketplace-install');
    }
  }, [paidItems, installingItemId]);

  const isInstalling =
    installingItemId !== null ||
    saveAppearanceTheme.isPending ||
    saveAppearanceIcon.isPending ||
    saveRemoteSkill.isPending ||
    installCatalogSkill.isPending ||
    importPackage.isPending;

  return (
    <WorkspaceShell>
      <ContextNav
        items={categoriesWithCounts}
        activeId={category}
        onSelect={(id) => {
          if (id === 'cloud') {
            navigate('/cloud');
            return;
          }
          setCategory(id as MarketCategory);
          setSelectedId(null);
        }}
        ariaLabel="Categorias do Marketplace"
        variant="editorial"
      />
      <MarketplaceExplorer
        items={items}
        selectedId={selectedId}
        isLoading={isLoading}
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
      />
      <MarketplaceContentArea
        selectedItem={selectedItem}
        category={category}
        isInstalling={isInstalling}
        installError={installError}
        onInstall={handleInstall}
        onPreview={handlePreview}
        onPublish={() => setPublishOpen(true)}
      />

      {/* Dialogs — preserved from original */}
      {publishOpen && <MarketplacePublishDialog onClose={() => setPublishOpen(false)} />}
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
          title="Instalar no projeto"
          description={`Selecione o projeto onde deseja instalar "${pendingInstallItem.title}".`}
          onSelect={handleProjectPickerSelect}
          onClose={() => setPendingInstallItem(null)}
          isPending={Boolean(installingItemId)}
        />
      )}
    </WorkspaceShell>
  );
}

// --- Column 2: Explorer ---

interface MarketplaceExplorerProps {
  items: MarketItem[];
  selectedId: string | null;
  isLoading: boolean;
  hasError: boolean;
  sort: MarketSortId;
  onSortChange: (sort: MarketSortId) => void;
  search: string;
  onSearchChange: (value: string) => void;
  onSelect: (id: string) => void;
  onPublish: () => void;
  onReload: () => void;
}

function MarketplaceExplorer({
  items,
  selectedId,
  isLoading,
  hasError,
  sort,
  onSortChange,
  search,
  onSearchChange,
  onSelect,
  onPublish,
  onReload,
}: MarketplaceExplorerProps) {
  const explorerControls = (
    <div className={styles.explorerControls}>
      <select value={sort} onChange={(e) => onSortChange(e.target.value as MarketSortId)} aria-label="Ordenar marketplace" className={styles.sortSelect}>
        {sortOptions.map((opt) => (
          <option key={opt.id} value={opt.id}>
            {opt.label}
          </option>
        ))}
      </select>
      <Button size="sm" leftIcon={<Icon name="Plus" size="sm" />} onClick={onPublish} className={styles.publishButton}>
        Publicar
      </Button>
    </div>
  );

  return (
    <ResourceExplorer
      title="Catálogo"
      icon="Market"
      count={items.length}
      search={search}
      onSearchChange={onSearchChange}
      searchPlaceholder="Buscar pacote..."
      controls={explorerControls}
      variant="editorial"
    >
      {isLoading && (
        <div style={{ padding: 20, textAlign: 'center' }}>
          <InlineStatus icon="Refresh" compact>
            Carregando catálogo...
          </InlineStatus>
        </div>
      )}
      {hasError && (
        <EmptyState
          icon="Market"
          title="Erro ao carregar"
          description="Não foi possível carregar o catálogo do marketplace."
          density="panel"
          tone="error"
          actions={[{ label: 'Recarregar', variant: 'primary', onClick: onReload }]}
        />
      )}
      {!isLoading &&
        !hasError &&
        items.map((item) => (
          <ResourceListItem
            key={item.id}
            id={item.id}
            name={item.title}
            description={`${kindLabel(item.type)} · ${item.sellerName?.trim() || 'Marketplace'} · ${item.downloadCount} inst.`}
            isActive={item.id === selectedId}
            onSelect={onSelect}
            icon={kindIcon(item.type)}
            badges={[...(item.active ? ['Ativo'] : item.installed ? ['Instalado'] : []), ...item.tags.slice(0, 1)]}
            badge={item.active ? 'Ativo' : item.installed ? 'Instalado' : (item.sourceLabel ?? item.tags[0])}
            variant="editorial"
          />
        ))}
      {!isLoading && !hasError && items.length === 0 && (
        <EmptyState
          icon="Market"
          title={search ? 'Nenhum resultado' : 'Nenhum item publicado'}
          description={search ? 'Ajuste a busca ou limpe o filtro.' : 'Publique um pacote para começar.'}
          density="panel"
          actions={[
            {
              label: 'Publicar pacote',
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
  installError: string | null;
  onInstall: (item: MarketItem) => void;
  onPreview: (item: MarketItem) => void;
  onPublish: () => void;
}

function MarketplaceContentArea({ selectedItem, category, isInstalling, installError, onInstall, onPreview, onPublish }: MarketplaceContentAreaProps) {
  if (!selectedItem) {
    return (
      <ContentShell
        breadcrumbs={['Marketplace', categoryLabel(category)]}
        title="Marketplace"
        description="Encontre, avalie e instale pacotes do catálogo."
        icon="Market"
        variant="editorial"
      >
        <EmptyState
          icon="Market"
          title="Nenhum pacote selecionado"
          description="Selecione um item na lista para ver detalhes, preview e opções de instalação."
          density="fill"
          actions={[
            {
              label: 'Publicar pacote',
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
        <Button
          variant="primary"
          size="sm"
          leftIcon={<Icon name="Download" size="sm" />}
          onClick={() => onInstall(selectedItem)}
          disabled={
            isInstalling ||
            selectedItem.active === true ||
            (selectedItem.installed === true && selectedItem.type !== 'theme' && selectedItem.type !== 'iconTheme') ||
            selectedItem.installable === false
          }
        >
          {selectedItem.active
            ? 'Ativo'
            : selectedItem.installed
              ? selectedItem.type === 'theme' || selectedItem.type === 'iconTheme'
                ? 'Aplicar'
                : 'Instalado'
              : 'Instalar'}
        </Button>
      }
    >
      <MarketplaceDetailPanel item={selectedItem} isInstalling={isInstalling} installError={installError} onPreview={onPreview} />
    </ContentShell>
  );
}

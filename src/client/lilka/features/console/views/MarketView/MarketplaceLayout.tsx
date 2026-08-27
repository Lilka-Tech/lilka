import { useMemo, useState } from 'react';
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
import { apiTrpc, apiTrpcClient, trpc } from '@/client/lilka/service';
import { MarketplaceDetailPanel } from './MarketplaceDetailPanel';
import { MarketplacePreviewDialog } from './MarketplacePreviewDialog';
import { MarketplacePublishDialog } from './MarketplacePublishDialog';
import { dispatchMarketInstall, type MarketInstallDispatch } from './marketInstall.handler';
import { buildMarketItems } from './marketView.mappers';
import type { ListingSummary, MarketFilterId, MarketItem, MarketSortId } from './types';

// --- Category definitions for Column 1 ---

type MarketCategory = 'discover' | 'agent' | 'agency' | 'skill' | 'theme' | 'iconTheme' | 'installed' | 'published' | 'cloud';

const MARKET_CATEGORIES: ContextNavItem[] = [
  { id: 'discover', label: 'Descobrir', icon: 'Search' },
  { id: 'agent', label: 'Agentes', icon: 'Agents' },
  { id: 'agency', label: 'Agências', icon: 'Agency' },
  { id: 'skill', label: 'Skills', icon: 'Sparkles' },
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
  if (kind === 'theme') return 'tema';
  return 'ícones';
}

function kindIcon(kind: MarketItem['type']): string {
  if (kind === 'agency') return 'Agency';
  if (kind === 'agent') return 'Agents';
  if (kind === 'skill') return 'Sparkles';
  if (kind === 'theme') return 'Settings';
  return 'File';
}

// --- Download helpers (same as MarketView) ---

const downloadTheme: MarketInstallDispatch['downloadTheme'] = async ({ marketplaceId }) => {
  const theme = await apiTrpcClient.appearanceRouter.getTheme.query(marketplaceId);
  return {
    marketplaceId: theme.marketplaceId,
    name: theme.name,
    description: theme.description ?? null,
    tokens: theme.tokens,
    background: theme.background ?? null,
    ui: theme.ui ?? null,
    editor: theme.editor ?? null,
    preview: theme.preview ?? null,
  };
};

const downloadIcon: MarketInstallDispatch['downloadIcon'] = async ({ marketplaceId }) => {
  const icon = await apiTrpcClient.appearanceRouter.getIcon.query(marketplaceId);
  return {
    marketplaceId: icon.marketplaceId,
    name: icon.name,
    description: icon.description ?? null,
    definition: icon.definition,
    assets: icon.assets,
    fallback: icon.fallback ?? null,
  };
};

const downloadAgency: MarketInstallDispatch['downloadAgency'] = async ({ id }) => {
  const entry = await apiTrpcClient.agencyCatalogRouter.downloadAgency.query(id);
  return {
    artifact: {
      packageJson: entry.artifact.packageJson as Awaited<ReturnType<MarketInstallDispatch['downloadAgency']>>['artifact']['packageJson'],
    },
  };
};

// --- Main layout component ---

export function MarketplaceLayout() {
  const navigate = useNavigate();
  const [category, setCategory] = useState<MarketCategory>('discover');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sort, setSort] = useState<MarketSortId>('recent');
  const [search, setSearch] = useState('');
  const [publishOpen, setPublishOpen] = useState(false);
  const [previewItem, setPreviewItem] = useState<MarketItem | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);
  const [installingItemId, setInstallingItemId] = useState<string | null>(null);
  const [pendingInstallItem, setPendingInstallItem] = useState<MarketItem | null>(null);

  const utils = trpc.useUtils();
  const filter = categoryToFilter(category);

  const agencyEnabled = filter === 'all' || filter === 'agent' || filter === 'agency';
  const themesEnabled = filter === 'all' || filter === 'theme';
  const iconsEnabled = filter === 'all' || filter === 'iconTheme';
  const skillsEnabled = filter === 'all' || filter === 'skill';

  const agencyCatalogQuery = apiTrpc.agencyCatalogRouter.browseAgencies.useQuery(
    {
      type: filter === 'agent' ? 'agent' : filter === 'agency' ? 'agency' : undefined,
      page: 1,
      limit: 24,
    },
    { enabled: agencyEnabled, staleTime: 30_000 },
  );

  const skillCatalogQuery = apiTrpc.skillCatalogRouter.searchSkills.useQuery(
    { query: search.trim(), limit: 24 },
    { enabled: skillsEnabled, staleTime: 45_000 },
  );
  const themeCatalogQuery = apiTrpc.appearanceRouter.browseCatalogThemes.useQuery(
    { query: search.trim(), limit: 24 },
    { enabled: themesEnabled, staleTime: 30_000 },
  );
  const iconCatalogQuery = apiTrpc.appearanceRouter.browseCatalogIcons.useQuery(
    { query: search.trim(), limit: 24 },
    { enabled: iconsEnabled, staleTime: 30_000 },
  );

  const localThemesQuery = trpc.appearanceThemeRouter.queryAppearanceThemes.useQuery(undefined, { staleTime: 30_000 });
  const localIconsQuery = trpc.appearanceIconRouter.queryAppearanceIcons.useQuery(undefined, { staleTime: 30_000 });
  const activeThemeQuery = trpc.appearanceThemeRouter.queryActiveAppearanceTheme.useQuery(undefined, { staleTime: 30_000 });
  const activeIconQuery = trpc.appearanceIconRouter.queryActiveAppearanceIcon.useQuery(undefined, { staleTime: 30_000 });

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
    const allItems = buildMarketItems({
      agencyEntries: agencyEnabled ? (agencyCatalogQuery.data?.entries ?? []) : [],
      skills: skillCatalogQuery.data ?? [],
      themeEntries: themeCatalogQuery.data ?? [],
      iconEntries: iconCatalogQuery.data ?? [],
      localInstallState,
      agencyEnabled,
      skillsEnabled,
      themesEnabled,
      iconsEnabled,
      skillsError: skillCatalogQuery.isError,
      themesError: themeCatalogQuery.isError,
      iconsError: iconCatalogQuery.isError,
      filter,
      search,
      sort,
    });

    // Apply category-specific secondary filtering
    if (category === 'installed') return allItems.filter((i) => i.installed || i.active);
    if (category === 'published') return allItems.filter((i) => i.sellerId !== null);
    return allItems;
  }, [
    agencyCatalogQuery.data?.entries,
    agencyEnabled,
    category,
    filter,
    iconCatalogQuery.data,
    iconCatalogQuery.isError,
    iconsEnabled,
    localInstallState,
    search,
    skillCatalogQuery.data,
    skillCatalogQuery.isError,
    skillsEnabled,
    sort,
    themeCatalogQuery.data,
    themeCatalogQuery.isError,
    themesEnabled,
  ]);

  const selectedItem = useMemo(() => items.find((i) => i.id === selectedId) ?? null, [items, selectedId]);

  // --- Catalog query status ---

  const catalogQueries = [
    { id: 'agents', enabled: agencyEnabled, query: agencyCatalogQuery },
    { id: 'skills', enabled: skillsEnabled, query: skillCatalogQuery },
    { id: 'themes', enabled: themesEnabled, query: themeCatalogQuery },
    { id: 'icons', enabled: iconsEnabled, query: iconCatalogQuery },
  ] as const;

  const activeCatalogQueries = catalogQueries.filter((entry) => entry.enabled);
  const failedCatalogQueries = activeCatalogQueries.filter((entry) => entry.query.isError);
  const isLoading = activeCatalogQueries.some((entry) => entry.query.isLoading);
  const hasBlockingLoadError = activeCatalogQueries.length > 0 && failedCatalogQueries.length === activeCatalogQueries.length;

  const reloadCatalog = () => {
    for (const entry of activeCatalogQueries) {
      void entry.query.refetch();
    }
  };

  // --- Counts for categories ---

  const categoryCounts = useMemo(() => {
    const allItems = buildMarketItems({
      agencyEntries: agencyCatalogQuery.data?.entries ?? [],
      skills: skillCatalogQuery.data ?? [],
      themeEntries: themeCatalogQuery.data ?? [],
      iconEntries: iconCatalogQuery.data ?? [],
      localInstallState,
      agencyEnabled: true,
      skillsEnabled: true,
      themesEnabled: true,
      iconsEnabled: true,
      skillsError: false,
      themesError: false,
      iconsError: false,
      filter: 'all',
      search: '',
      sort: 'recent',
    });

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
  }, [agencyCatalogQuery.data?.entries, iconCatalogQuery.data, localInstallState, skillCatalogQuery.data, themeCatalogQuery.data]);

  const categoriesWithCounts = useMemo(() => MARKET_CATEGORIES.map((c) => ({ ...c, count: categoryCounts[c.id as MarketCategory] })), [categoryCounts]);

  // --- Install handlers ---

  const handlePreview = (item: MarketItem) => {
    setInstallError(null);
    setPreviewItem(item);
  };

  const handleInstall = (item: ListingSummary) => {
    setInstallError(null);
    const marketItem = item as MarketItem;
    if (installingItemId && installingItemId !== marketItem.id) return;

    if ((marketItem.type === 'agent' || marketItem.type === 'agency') && marketItem.agencyCatalogId) {
      setPendingInstallItem(marketItem);
      return;
    }

    executeInstall(marketItem);
  };

  const executeInstall = (marketItem: MarketItem, projectId?: string) => {
    setInstallingItemId(marketItem.id);

    void dispatchMarketInstall(marketItem, {
      saveAppearanceTheme: (input) => saveAppearanceTheme.mutateAsync(input) as Promise<{ id: string }>,
      saveAppearanceIcon: (input) => saveAppearanceIcon.mutateAsync(input) as Promise<{ id: string }>,
      saveRemoteSkill: (input) => saveRemoteSkill.mutateAsync(input),
      importPackage: (input) => importPackage.mutateAsync({ packageJson: input, projectId }),
      downloadSkill: ({ ref }) => apiTrpcClient.skillCatalogRouter.downloadSkill.query({ ref }),
      downloadTheme,
      downloadIcon,
      downloadAgency,
    })
      .then(() => {
        if (marketItem.type === 'theme' || marketItem.type === 'iconTheme') invalidateLocalAppearance();
        if (marketItem.type === 'skill') void utils.skillRouter.querySkills.invalidate();
        if (marketItem.type === 'agent' || marketItem.type === 'agency') {
          void utils.agentRouter.queryAgents.invalidate();
          void utils.agencyRouter.queryAgencies.invalidate();
          void utils.projectRouter.queryProjects.invalidate();
        }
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

  const isInstalling =
    installingItemId !== null || saveAppearanceTheme.isPending || saveAppearanceIcon.isPending || saveRemoteSkill.isPending || importPackage.isPending;

  return (
    <WorkspaceShell>
      <ContextNav
        items={categoriesWithCounts}
        activeId={category}
        onSelect={(id) => {
          if (id === 'cloud') { navigate('/cloud'); return; }
          setCategory(id as MarketCategory);
          setSelectedId(null);
        }}
        ariaLabel="Categorias do Marketplace"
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
  const sortAction = (
    <select
      value={sort}
      onChange={(e) => onSortChange(e.target.value as MarketSortId)}
      aria-label="Ordenar marketplace"
      style={{
        height: 26,
        border: '1px solid var(--lk-border)',
        borderRadius: 5,
        background: 'var(--lk-bg-2)',
        color: 'var(--lk-fg)',
        fontSize: 10.5,
        padding: '0 6px',
        cursor: 'pointer',
      }}
    >
      {sortOptions.map((opt) => (
        <option key={opt.id} value={opt.id}>
          {opt.label}
        </option>
      ))}
    </select>
  );

  return (
    <ResourceExplorer
      title="Catálogo"
      icon="Market"
      count={items.length}
      search={search}
      onSearchChange={onSearchChange}
      searchPlaceholder="Buscar pacote..."
      onCreateClick={onPublish}
      createLabel="Publicar pacote"
      headerActions={sortAction}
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
          />
        ))}
      {!isLoading && !hasError && items.length === 0 && (
        <EmptyState
          icon="Market"
          title={search ? 'Nenhum resultado' : 'Nenhum item publicado'}
          description={search ? 'Ajuste a busca ou limpe o filtro.' : 'Publique um pacote para começar.'}
          density="panel"
          actions={[{ label: 'Publicar pacote', variant: 'primary', onClick: onPublish }]}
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
      >
        <EmptyState
          icon="Market"
          title="Nenhum pacote selecionado"
          description="Selecione um item na lista para ver detalhes, preview e opções de instalação."
          density="fill"
          actions={[{ label: 'Publicar pacote', variant: 'primary', onClick: onPublish }]}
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
      <MarketplaceDetailPanel item={selectedItem} isInstalling={isInstalling} installError={installError} onInstall={onInstall} onPreview={onPreview} />
    </ContentShell>
  );
}

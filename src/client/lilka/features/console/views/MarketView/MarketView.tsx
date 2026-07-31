import { Store } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { apiTrpc, apiTrpcClient, trpc } from '@/client/lilka/service';
import { FeatureCard } from './FeatureCard';
import { MarketCard } from './MarketCard';
import { MarketplacePreviewDialog } from './MarketplacePreviewDialog';
import { MarketplacePublishDialog } from './MarketplacePublishDialog';
import { dispatchMarketInstall, type MarketInstallDispatch } from './marketInstall.handler';
import { buildMarketItems } from './marketView.mappers';
import type { ListingSummary, MarketFilterId, MarketItem, MarketSortId } from './types';

const heroStyle: CSSProperties = {
  padding: '16px 20px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  flexWrap: 'wrap',
};

const filterBarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '10px 20px',
  borderBottom: '1px solid var(--lk-border)',
  flexWrap: 'wrap',
};

const sortSelectStyle: CSSProperties = {
  ...inputStyle,
  width: '100%',
  paddingLeft: 30,
  paddingRight: 28,
  appearance: 'none',
  cursor: 'pointer',
};

const gridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 272px), 1fr))',
  gap: 12,
};

const featuredRowStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 272px), 1fr))',
  gap: 12,
  marginBottom: 16,
};

const sectionLabelStyle: CSSProperties = {
  fontSize: 12,
  color: 'var(--lk-fg-3)',
  fontWeight: 600,
  marginTop: 4,
  marginBottom: 10,
  display: 'flex',
  alignItems: 'center',
  gap: 6,
};

const workflowStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  flexWrap: 'wrap',
  flex: '2 1 520px',
  minWidth: 0,
};

const workflowStepStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  minHeight: 28,
  padding: '0 10px',
  border: '1px solid var(--lk-border)',
  borderRadius: 8,
  background: 'var(--lk-panel)',
  color: 'var(--lk-fg-2)',
  fontSize: 11.5,
  fontWeight: 600,
  whiteSpace: 'nowrap',
};

const workflowDividerStyle: CSSProperties = {
  color: 'var(--lk-fg-4)',
  fontSize: 11,
};

const filterTabsStyle: CSSProperties = {
  display: 'flex',
  gap: 4,
  flexWrap: 'wrap',
  background: 'var(--lk-bg-2)',
  padding: 2,
  borderRadius: 6,
  border: '1px solid var(--lk-border)',
  maxWidth: '100%',
};

const searchBoxStyle: CSSProperties = {
  position: 'relative',
  flex: '1 1 220px',
  maxWidth: 320,
  minWidth: 160,
};

const sortBoxStyle: CSSProperties = {
  position: 'relative',
  flex: '0 1 190px',
  minWidth: 150,
};

const visuallyHiddenStyle: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  padding: 0,
  margin: -1,
  overflow: 'hidden',
  clip: 'rect(0, 0, 0, 0)',
  whiteSpace: 'nowrap',
  border: 0,
};

const sortOptions: { id: MarketSortId; label: string }[] = [
  { id: 'recent', label: 'Mais recentes' },
  { id: 'trending', label: 'Em alta' },
  { id: 'famous', label: 'Mais famosos' },
];

function collectMarketplaceIds(records: Array<{ marketplaceId?: unknown }> | undefined): Set<string> {
  return new Set((records ?? []).map((record) => record.marketplaceId).filter((value): value is string => typeof value === 'string' && value.length > 0));
}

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

export function MarketView() {
  const [filter, setFilter] = useState<MarketFilterId>('all');
  const [sort, setSort] = useState<MarketSortId>('recent');
  const [search, setSearch] = useState('');
  const [publishOpen, setPublishOpen] = useState(false);
  const [previewItem, setPreviewItem] = useState<MarketItem | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);
  const [installingItemId, setInstallingItemId] = useState<string | null>(null);

  const utils = trpc.useUtils();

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
    return buildMarketItems({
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
  }, [
    agencyCatalogQuery.data?.entries,
    agencyEnabled,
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

  const featured = items.slice(0, 3);
  const rest = items.slice(3);
  const activeFiltersCount = Number(Boolean(search.trim())) + Number(filter !== 'all');
  const visualItemsCount = items.filter((i) => i.type === 'theme' || i.type === 'iconTheme').length;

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
  const hasPartialLoadError = failedCatalogQueries.length > 0 && !hasBlockingLoadError;
  const loadErrorMessage =
    failedCatalogQueries
      .map((entry) => {
        const error = entry.query.error;
        if (error instanceof Error && error.message.trim()) return `${entry.id}: ${error.message}`;
        return entry.id;
      })
      .join(' · ') || null;
  const reloadCatalog = () => {
    for (const entry of activeCatalogQueries) {
      void entry.query.refetch();
    }
  };

  const handlePreview = (item: MarketItem) => {
    setInstallError(null);
    setPreviewItem(item);
  };

  const handleInstall = (item: ListingSummary) => {
    setInstallError(null);
    const marketItem = item as MarketItem;
    if (installingItemId && installingItemId !== marketItem.id) return;

    setInstallingItemId(marketItem.id);

    void dispatchMarketInstall(marketItem, {
      saveAppearanceTheme: (input) => saveAppearanceTheme.mutateAsync(input) as Promise<{ id: string }>,
      saveAppearanceIcon: (input) => saveAppearanceIcon.mutateAsync(input) as Promise<{ id: string }>,
      saveRemoteSkill: (input) => saveRemoteSkill.mutateAsync(input),
      importPackage: (input) => importPackage.mutateAsync({ packageJson: input }),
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
        }
      })
      .catch((error) => {
        setInstallError(error instanceof Error ? error.message : 'Erro ao instalar item do marketplace.');
      })
      .finally(() => {
        setInstallingItemId(null);
      });
  };

  const isInstalling =
    installingItemId !== null || saveAppearanceTheme.isPending || saveAppearanceIcon.isPending || saveRemoteSkill.isPending || importPackage.isPending;

  return (
    <main style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, minWidth: 0, overflow: 'hidden' }} aria-label="Marketplace do Agent Stack">
      <header style={heroStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: '1 1 280px' }}>
          <Icon name="Market" size="md" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <h1 style={{ fontSize: 15, fontWeight: 700, color: 'var(--lk-fg-2)', margin: 0 }}>Marketplace</h1>
            <div style={{ fontSize: 13, color: 'var(--lk-fg-3)', marginTop: 2, lineHeight: 1.45 }}>
              Encontre pacotes, avalie o preview público e instale, aplique ou publique sem sair do console.
            </div>
          </div>
        </div>
        <div style={workflowStyle}>
          <WorkflowStep icon="Search" label={`Encontrar ${items.length}`} />
          <span style={workflowDividerStyle} aria-hidden="true">
            /
          </span>
          <WorkflowStep icon="Eye" label={`Avaliar ${featured.length}`} />
          <span style={workflowDividerStyle} aria-hidden="true">
            /
          </span>
          <WorkflowStep icon="Download" label={visualItemsCount ? `Instalar ou aplicar (${visualItemsCount} visuais)` : 'Instalar ou aplicar'} />
        </div>
        <Button variant="primary" leftIcon={<Icon name="Plus" size="sm" />} onClick={() => setPublishOpen(true)}>
          Publicar pacote
        </Button>
      </header>

      <div style={filterBarStyle}>
        <fieldset style={{ ...filterTabsStyle, margin: 0 }}>
          <legend style={visuallyHiddenStyle}>Filtrar marketplace por tipo</legend>
          {[
            { id: 'all' as const, l: 'Tudo' },
            { id: 'agent' as const, l: 'Agentes' },
            { id: 'agency' as const, l: 'Agências' },
            { id: 'skill' as const, l: 'Skills' },
            { id: 'theme' as const, l: 'Temas' },
            { id: 'iconTheme' as const, l: 'Ícones' },
          ].map((t) => {
            const active = filter === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setFilter(t.id)}
                aria-pressed={active}
                style={{
                  padding: '4px 14px',
                  minHeight: 32,
                  borderRadius: 6,
                  background: active ? 'var(--lk-panel)' : 'transparent',
                  border: 0,
                  color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
                  fontSize: 12,
                  fontWeight: active ? 600 : 500,
                  cursor: 'pointer',
                  boxShadow: active ? 'var(--lk-sh-1)' : 'none',
                }}
              >
                {t.l}
              </button>
            );
          })}
        </fieldset>
        <div style={{ flex: '1 1 0', minWidth: 0 }} />
        <div style={searchBoxStyle}>
          <label htmlFor="marketplace-search" style={visuallyHiddenStyle}>
            Filtrar marketplace por nome
          </label>
          <Icon name="Search" size="sm" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }} />
          <input
            id="marketplace-search"
            aria-label="Filtrar marketplace por nome"
            placeholder="Buscar pacote"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ ...inputStyle, minHeight: 36, paddingLeft: 30 }}
          />
        </div>
        <div style={sortBoxStyle}>
          <label htmlFor="marketplace-sort" style={visuallyHiddenStyle}>
            Ordenar marketplace
          </label>
          <Icon
            name="Sliders"
            size="sm"
            style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)', pointerEvents: 'none' }}
          />
          <select
            id="marketplace-sort"
            value={sort}
            onChange={(event) => setSort(event.target.value as MarketSortId)}
            style={{ ...sortSelectStyle, minHeight: 36 }}
          >
            {sortOptions.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
          <Icon
            name="Chev"
            size="sm"
            style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)', pointerEvents: 'none' }}
          />
        </div>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '20px 20px 32px', background: 'var(--lk-bg-2)', minWidth: 0 }}>
        {isLoading && (
          <InlineStatus compact icon="Refresh" style={{ marginBottom: 16 }}>
            Carregando catálogo do marketplace.
          </InlineStatus>
        )}
        {hasBlockingLoadError && (
          <EmptyState
            icon="Market"
            title="Não foi possível carregar o marketplace"
            description={
              loadErrorMessage
                ? `Revise a API remota e tente recarregar o catálogo. Detalhes: ${loadErrorMessage}`
                : 'Revise a API remota e tente recarregar o catálogo.'
            }
            tone="error"
            role="alert"
            actions={[{ label: 'Recarregar catálogo', variant: 'primary', onClick: reloadCatalog }]}
          />
        )}
        {hasPartialLoadError && (
          <InlineStatus tone="warning" compact style={{ marginBottom: 16 }}>
            Parte do catálogo está indisponível{loadErrorMessage ? `: ${loadErrorMessage}` : ''}. Os itens carregados continuam disponíveis.
          </InlineStatus>
        )}
        {installError && (
          <InlineStatus tone="error" compact style={{ marginBottom: 16 }} role="alert">
            {installError}
          </InlineStatus>
        )}
        {isInstalling && (
          <InlineStatus icon="Download" compact style={{ marginBottom: 16 }}>
            Instalando pacote do marketplace…
          </InlineStatus>
        )}

        {featured.length > 0 && (
          <>
            <div style={sectionLabelStyle}>
              <Icon name="Eye" size="sm" /> Avaliar primeiro
            </div>
            <div style={featuredRowStyle}>
              {featured[0] && <FeatureCard item={featured[0]} onOpen={(item) => handlePreview(item as MarketItem)} onInstall={handleInstall} />}
              {featured[1] && <MarketCard item={featured[1]} compact onOpen={(item) => handlePreview(item as MarketItem)} onInstall={handleInstall} />}
              {featured[2] && <MarketCard item={featured[2]} compact onOpen={(item) => handlePreview(item as MarketItem)} onInstall={handleInstall} />}
            </div>
          </>
        )}

        <div style={sectionLabelStyle}>
          <Icon name="Search" size="sm" /> Catálogo ({items.length}
          {activeFiltersCount > 0 ? `, ${activeFiltersCount} filtro${activeFiltersCount > 1 ? 's' : ''}` : ''})
        </div>
        {items.length === 0 && !isLoading && (
          <EmptyState
            icon={Store}
            title={search || filter !== 'all' ? 'Nenhum item corresponde aos filtros' : 'Nenhum item publicado'}
            description={
              search || filter !== 'all'
                ? 'Os filtros atuais não retornaram pacotes. Limpe a busca para voltar ao catálogo completo.'
                : 'Publique uma agência, agente, skill, tema ou pacote de ícones para disponibilizar o primeiro pacote neste ambiente.'
            }
            actions={[
              ...(search || filter !== 'all'
                ? [
                    {
                      label: 'Limpar filtros',
                      variant: 'secondary' as const,
                      onClick: () => {
                        setSearch('');
                        setFilter('all');
                      },
                    },
                  ]
                : []),
              {
                label: 'Publicar pacote',
                variant: 'primary',
                onClick: () => setPublishOpen(true),
              },
            ]}
          />
        )}
        <div style={gridStyle}>
          {rest.map((it) => (
            <MarketCard key={it.id} item={it} onOpen={(item) => handlePreview(item as MarketItem)} onInstall={handleInstall} />
          ))}
        </div>
      </div>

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
    </main>
  );
}

function WorkflowStep({ icon, label }: { icon: 'Search' | 'Eye' | 'Download'; label: string }) {
  return (
    <span style={workflowStepStyle}>
      <Icon name={icon} size="sm" />
      {label}
    </span>
  );
}

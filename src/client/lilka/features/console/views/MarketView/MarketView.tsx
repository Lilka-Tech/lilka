// @ts-nocheck
import { Store } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { apiTrpc, apiTrpcClient, trpc } from '@/client/lilka/service';
import { FeatureCard } from './FeatureCard';
import { MarketCard } from './MarketCard';
import { MarketplacePreviewDialog } from './MarketplacePreviewDialog';
import { MarketplacePublishDialog } from './MarketplacePublishDialog';
import { dispatchMarketInstall } from './marketInstall.handler';
import { buildMarketItems } from './marketView.mappers';
import type { ListingSummary, MarketFilterId, MarketItem, MarketSortId } from './types';

const heroStyle: CSSProperties = {
  padding: '18px 22px 14px',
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
  gap: 12,
  padding: '12px 22px',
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
  gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))',
  gap: 14,
};

const featuredRowStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))',
  gap: 14,
  marginBottom: 24,
};

const sectionLabelStyle: CSSProperties = {
  fontSize: 10.5,
  textTransform: 'uppercase',
  letterSpacing: 0.6,
  color: 'var(--lk-fg-4)',
  fontWeight: 600,
  marginBottom: 12,
  display: 'flex',
  alignItems: 'center',
  gap: 6,
};

const heroStatsStyle: CSSProperties = {
  display: 'flex',
  gap: 14,
  flexWrap: 'wrap',
  justifyContent: 'flex-end',
  fontFamily: 'var(--lk-ff-mono)',
  flex: '0 1 420px',
  minWidth: 0,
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
  minWidth: 180,
};

const sortBoxStyle: CSSProperties = {
  position: 'relative',
  flex: '0 1 190px',
  minWidth: 160,
};

const sortOptions: { id: MarketSortId; label: string }[] = [
  { id: 'recent', label: 'Mais recentes' },
  { id: 'trending', label: 'Trending' },
  { id: 'famous', label: 'Mais famosos' },
];

export function MarketView() {
  const [filter, setFilter] = useState<MarketFilterId>('all');
  const [sort, setSort] = useState<MarketSortId>('recent');
  const [search, setSearch] = useState('');
  const [publishOpen, setPublishOpen] = useState(false);
  const [previewItem, setPreviewItem] = useState<MarketItem | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);
  const [isRemoteSkillDownloadPending, setIsRemoteSkillDownloadPending] = useState(false);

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

  const importPackage = trpc.packageRouter.importPackage.useMutation({
    onSuccess: () => {
      setInstallError(null);
      setPreviewItem(null);
    },
    onError: (error) => {
      setInstallError(error.message ?? 'Erro ao importar pacote.');
    },
  });

  const localInstallState = useMemo(() => {
    const installedThemeMarketplaceIds = new Set(
      (localThemesQuery.data ?? []).map((theme) => theme.marketplaceId).filter((value): value is string => typeof value === 'string' && value.length > 0),
    );
    const installedIconMarketplaceIds = new Set(
      (localIconsQuery.data ?? []).map((icon) => icon.marketplaceId).filter((value): value is string => typeof value === 'string' && value.length > 0),
    );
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

  const handlePreview = (item: MarketItem) => {
    setInstallError(null);
    setPreviewItem(item);
  };

  const handleInstall = (item: ListingSummary) => {
    setInstallError(null);
    const marketItem = item as MarketItem;
    if (marketItem.skillCatalogRef && !marketItem.installed) {
      if (isRemoteSkillDownloadPending || saveRemoteSkill.isPending) return;
      setIsRemoteSkillDownloadPending(true);
    }
    if (isInstalling && !marketItem.skillCatalogRef) return;

    void dispatchMarketInstall(marketItem, {
      saveAppearanceTheme: (input) => saveAppearanceTheme.mutateAsync(input),
      saveAppearanceIcon: (input) => saveAppearanceIcon.mutateAsync(input),
      saveRemoteSkill: saveRemoteSkill.mutate,
      importPackage: importPackage.mutateAsync,
      downloadSkill: ({ ref }) => apiTrpcClient.skillCatalogRouter.downloadSkill.query({ ref }),
      downloadTheme: ({ marketplaceId }) => apiTrpcClient.appearanceRouter.getTheme.query(marketplaceId),
      downloadIcon: ({ marketplaceId }) => apiTrpcClient.appearanceRouter.getIcon.query(marketplaceId),
      downloadAgency: apiTrpcClient.agencyCatalogRouter.downloadAgency.query,
    })
      .then(() => {
        if (marketItem.type === 'theme' || marketItem.type === 'iconTheme') invalidateLocalAppearance();
      })
      .catch((error) => {
        setInstallError(error instanceof Error ? error.message : 'Erro ao instalar item do marketplace.');
      })
      .finally(() => {
        if (marketItem.skillCatalogRef && !marketItem.installed) {
          setIsRemoteSkillDownloadPending(false);
        }
      });
  };

  const isInstalling =
    isRemoteSkillDownloadPending || saveAppearanceTheme.isPending || saveAppearanceIcon.isPending || saveRemoteSkill.isPending || importPackage.isPending;

  return (
    <section style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, minWidth: 0, overflow: 'hidden' }} aria-label="Marketplace do Console">
      <header style={heroStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: '1 1 280px' }}>
          <Icon name="Market" size="md" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 16, fontWeight: 650 }}>Marketplace</div>
            <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', marginTop: 1, lineHeight: 1.35 }}>
              Agentes, agências, skills e aparência prontos para instalar.
            </div>
          </div>
        </div>
        <div style={heroStatsStyle}>
          <MStat n={String(items.filter((i) => i.type === 'agent').length)} l="agentes" />
          <MStat n={String(items.filter((i) => i.type === 'agency').length)} l="agências" />
          <MStat n={String(items.filter((i) => i.type === 'skill').length)} l="skills" />
          <MStat n={String(items.filter((i) => i.type === 'theme' || i.type === 'iconTheme').length)} l="visual" />
          <MStat n={String(items.reduce((s, i) => s + i.downloadCount, 0))} l="instalações" />
        </div>
        <Button variant="primary" leftIcon={<Icon name="Plus" size="sm" />} onClick={() => setPublishOpen(true)}>
          Publicar
        </Button>
      </header>

      <div style={filterBarStyle}>
        <div style={filterTabsStyle}>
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
                style={{
                  padding: '4px 14px',
                  height: 24,
                  borderRadius: 4,
                  background: active ? 'var(--lk-panel)' : 'transparent',
                  border: 0,
                  color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
                  fontSize: 11.5,
                  fontWeight: active ? 600 : 500,
                  cursor: 'pointer',
                  boxShadow: active ? 'var(--lk-sh-1)' : 'none',
                }}
              >
                {t.l}
              </button>
            );
          })}
        </div>
        <div style={{ flex: '1 1 24px' }} />
        <div style={searchBoxStyle}>
          <Icon name="Search" size="sm" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }} />
          <input placeholder="Filtrar por nome…" value={search} onChange={(e) => setSearch(e.target.value)} style={{ ...inputStyle, paddingLeft: 30 }} />
        </div>
        <div style={sortBoxStyle}>
          <Icon
            name="Sliders"
            size="sm"
            style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)', pointerEvents: 'none' }}
          />
          <select value={sort} onChange={(event) => setSort(event.target.value as MarketSortId)} style={sortSelectStyle} aria-label="Ordenar marketplace">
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

      <div style={{ flex: 1, overflowY: 'auto', padding: 24, background: 'var(--lk-bg-2)' }}>
        {isLoading && <div style={{ color: 'var(--lk-fg-3)', fontSize: 12.5, padding: 32, textAlign: 'center' }}>Carregando listings…</div>}
        {hasBlockingLoadError && (
          <div style={{ color: 'var(--lk-err)', fontSize: 12.5, padding: 32, textAlign: 'center' }}>
            Erro ao carregar o marketplace.
            {loadErrorMessage ? <div style={{ marginTop: 8, color: 'var(--lk-fg-3)', fontSize: 11.5 }}>{loadErrorMessage}</div> : null}
            <div style={{ marginTop: 8, color: 'var(--lk-fg-3)', fontSize: 11.5 }}>
              Verifique se a API remota está rodando (`bun run start:api:dev` ou `bun run start:dev`).
            </div>
          </div>
        )}
        {hasPartialLoadError && (
          <div style={{ color: 'var(--lk-fg-3)', fontSize: 12.5, padding: '0 0 16px', textAlign: 'center' }}>
            Parte do catálogo está indisponível{loadErrorMessage ? `: ${loadErrorMessage}` : ''}.
          </div>
        )}

        {featured.length > 0 && (
          <>
            <div style={sectionLabelStyle}>
              <Icon name="Star" size="sm" /> Destaques da semana
            </div>
            <div style={featuredRowStyle}>
              {featured[0] && <FeatureCard item={featured[0]} onOpen={(item) => handlePreview(item as MarketItem)} onInstall={handleInstall} />}
              {featured[1] && <MarketCard item={featured[1]} compact onOpen={(item) => handlePreview(item as MarketItem)} />}
              {featured[2] && <MarketCard item={featured[2]} compact onOpen={(item) => handlePreview(item as MarketItem)} />}
            </div>
          </>
        )}

        <div style={{ ...sectionLabelStyle, marginBottom: 12 }}>Todos ({items.length})</div>
        {items.length === 0 && !isLoading && (
          <EmptyState
            icon={Store}
            title={search || filter !== 'all' ? 'Nenhum resultado encontrado' : 'Marketplace vazio'}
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
            <MarketCard key={it.id} item={it} onOpen={(item) => handlePreview(item as MarketItem)} />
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
    </section>
  );
}

function MStat({ n, l }: { n: string; l: string }) {
  return (
    <div style={{ textAlign: 'right' }}>
      <div style={{ fontSize: 16, fontWeight: 600 }}>{n}</div>
      <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)' }}>{l}</div>
    </div>
  );
}

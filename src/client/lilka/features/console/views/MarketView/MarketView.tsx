import { Store } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { apiTrpc, trpc } from '@/client/lilka/service';
import type { SkillCatalogResult } from '@/server/lilka/skills/domain/types/skill-catalog.types';
import type { ColorThemeManifest, IconThemeManifest, MarketplaceAppearanceExtension } from '@/server/shared/schemas/appearance-schemas';
import { FeatureCard } from './FeatureCard';
import { MarketCard } from './MarketCard';
import { MarketplacePreviewDialog } from './MarketplacePreviewDialog';
import { MarketplacePublishDialog } from './MarketplacePublishDialog';

type FilterId = 'all' | 'agent' | 'agency' | 'skill' | 'theme' | 'iconTheme';
type SortId = 'recent' | 'trending' | 'famous';

/** Unified listing shape used across all marketplace sources. */
export interface ListingSummary {
  id: string;
  sellerId: string | null;
  sellerName: string | null;
  sellerAvatarUrl: string | null;
  type: string;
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

type MarketItem = ListingSummary & {
  appearanceExtensionId?: string;
  appearanceThemeId?: string;
  appearanceIconThemeId?: string;
  skillCatalogRef?: string;
  sourceLabel?: string;
  installed?: boolean;
  installable?: boolean;
  active?: boolean;
  installUnavailableReason?: string;
};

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

const sortOptions: { id: SortId; label: string }[] = [
  { id: 'recent', label: 'Mais recentes' },
  { id: 'trending', label: 'Trending' },
  { id: 'famous', label: 'Mais famosos' },
];

/**
 * MarketView — marketplace hero + featured row + grid.
 * Consumes `marketplaceRouter.listListings` (page/limit/type filter). Since the
 * server schema lacks `rating`, `reviews`, `verified`, `priceKind`, `agents` —
 * those mock fields are simply omitted and only `downloadCount` is shown.
 */
export function MarketView() {
  const [filter, setFilter] = useState<FilterId>('all');
  const [sort, setSort] = useState<SortId>('recent');
  const [search, setSearch] = useState('');
  const [publishOpen, setPublishOpen] = useState(false);
  const [previewItem, setPreviewItem] = useState<MarketItem | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);

  const utils = trpc.useUtils();
  const apiUtils = apiTrpc.useUtils();

  const agencyCatalogQuery = apiTrpc.agencyCatalogRouter.browseAgencies.useQuery({
    type: filter === 'agent' ? 'agent' : filter === 'agency' ? 'agency' : undefined,
    page: 1,
    limit: 24,
  }, { enabled: filter === 'all' || filter === 'agent' || filter === 'agency' });

  const appearanceEnabled = filter === 'all' || filter === 'theme' || filter === 'iconTheme';
  const colorThemesEnabled = filter === 'all' || filter === 'theme';
  const iconThemesEnabled = filter === 'all' || filter === 'iconTheme';
  const activeThemeQuery = trpc.appearanceThemeRouter.queryActiveAppearanceTheme.useQuery(undefined, { enabled: colorThemesEnabled, staleTime: 30_000 });
  const activeIconQuery = trpc.appearanceIconRouter.queryActiveAppearanceIcon.useQuery(undefined, { enabled: iconThemesEnabled, staleTime: 30_000 });
  const colorThemesQuery = trpc.appearanceThemeRouter.queryAppearanceThemes.useQuery(undefined, { enabled: colorThemesEnabled, staleTime: 30_000 });
  const iconThemesQuery = trpc.appearanceIconRouter.queryAppearanceIcons.useQuery(undefined, { enabled: iconThemesEnabled, staleTime: 30_000 });
  const skillsEnabled = filter === 'all' || filter === 'skill';
  const skillCatalogQuery = trpc.skillRouter.searchSkillCatalog.useQuery(
    {
      query: search.trim(),
      sources: search.trim().length >= 2 ? ['installed', 'skills-sh', 'huggingface', 'skillregistry'] : ['installed'],
      limit: 24,
      // biome-ignore lint/style/useNamingConvention: backend/catalog contract uses tool-style snake_case.
      include_files: false,
    },
    { enabled: skillsEnabled, staleTime: 45_000 },
  );

  const invalidateAppearance = () => {
    void utils.appearanceThemeRouter.queryAppearanceThemes.invalidate();
    void utils.appearanceThemeRouter.queryActiveAppearanceTheme.invalidate();
    void utils.appearanceIconRouter.queryAppearanceIcons.invalidate();
    void utils.appearanceIconRouter.queryActiveAppearanceIcon.invalidate();
    void utils.appearanceIconRouter.resolveAppearanceIcons.invalidate();
  };

  const activateAppearanceTheme = trpc.appearanceThemeRouter.activateAppearanceTheme.useMutation({
    onSuccess: () => {
      invalidateAppearance();
      setInstallError(null);
      setPreviewItem(null);
    },
    onError: (error) => {
      setInstallError(error.message ?? 'Erro ao aplicar aparência.');
    },
  });
  const activateAppearanceIcon = trpc.appearanceIconRouter.activateAppearanceIcon.useMutation({
    onSuccess: () => {
      invalidateAppearance();
      setInstallError(null);
      setPreviewItem(null);
    },
    onError: (error) => {
      setInstallError(error.message ?? 'Erro ao aplicar ícones.');
    },
  });

  const installCatalogSkill = trpc.skillRouter.installCatalogSkill.useMutation({
    onSuccess: () => {
      void utils.skillRouter.searchSkillCatalog.invalidate();
      void utils.skillRouter.querySkills.invalidate();
      setInstallError(null);
      setPreviewItem(null);
    },
    onError: (error) => {
      setInstallError(error.message ?? 'Erro ao instalar skill.');
    },
  });

  const items: MarketItem[] = useMemo(() => {
    const availableColorThemes: ColorThemeManifest[] = (
      (colorThemesQuery.data ?? []) as Array<{ id?: unknown; name?: unknown; marketplaceId?: unknown; tokens?: unknown; preview?: unknown }>
    ).map((theme) => ({
      id: readString(theme.id, ''),
      label: readString(theme.name, 'Lilka Theme'),
      sourceExtensionId: typeof theme.marketplaceId === 'string' ? `lilka-marketplace:${theme.marketplaceId}` : 'lilka-local:appearance-theme',
      tokens: readStringRecord(theme.tokens),
      preview: isRecord(theme.preview) ? (theme.preview as ColorThemeManifest['preview']) : undefined,
    }));
    const availableIconThemes: IconThemeManifest[] = (
      (iconThemesQuery.data ?? []) as Array<{ id?: unknown; name?: unknown; marketplaceId?: unknown; assets?: unknown }>
    ).map((theme) => ({
      id: readString(theme.id, ''),
      label: readString(theme.name, 'Lilka Icons'),
      sourceExtensionId: typeof theme.marketplaceId === 'string' ? `lilka-marketplace:${theme.marketplaceId}` : 'lilka-local:appearance-icon',
      capabilities: {
        fileIcons: true,
        folderIcons: true,
        svg: Object.values(readStringRecord(theme.assets)).some((asset) => asset.startsWith('data:image/svg+xml')),
      },
    }));
    const activeThemeId = readString((activeThemeQuery.data as { id?: unknown } | undefined)?.id, '');
    const activeIconId = readString((activeIconQuery.data as { id?: unknown } | undefined)?.id, '');
    const data = dedupeMarketItems([
      ...toAgencyCatalogMarketItems(agencyCatalogQuery.data?.entries ?? []),
      ...toSkillCatalogMarketItems(skillsEnabled && !skillCatalogQuery.isError ? (skillCatalogQuery.data ?? []) : []),
      ...toAvailableColorThemeItems(colorThemesEnabled && !colorThemesQuery.isError ? availableColorThemes : [], activeThemeId || null),
      ...toAvailableIconThemeItems(iconThemesEnabled && !iconThemesQuery.isError ? availableIconThemes : [], activeIconId || null),
    ]);
    const q = search.trim().toLowerCase();
    const filtered = q ? data.filter((i) => i.title.toLowerCase().includes(q) || i.description.toLowerCase().includes(q)) : data;
    const sorted = [...filtered];
    if (sort === 'famous') {
      sorted.sort((a, b) => b.downloadCount - a.downloadCount || a.title.localeCompare(b.title));
    } else if (sort === 'trending') {
      sorted.sort((a, b) => getTrendingScore(b) - getTrendingScore(a) || getListingTime(b) - getListingTime(a) || a.title.localeCompare(b.title));
    } else {
      sorted.sort((a, b) => getListingTime(b) - getListingTime(a) || a.title.localeCompare(b.title));
    }
    return sorted;
  }, [
    activeIconQuery.data?.id,
    activeThemeQuery.data?.id,
    agencyCatalogQuery.data?.entries,
    colorThemesEnabled,
    colorThemesQuery.data,
    colorThemesQuery.isError,
    iconThemesEnabled,
    iconThemesQuery.data,
    iconThemesQuery.isError,
    search,
    skillCatalogQuery.data,
    skillCatalogQuery.isError,
    skillsEnabled,
    sort,
  ]);

  const featured = items.slice(0, 3);
  const rest = items.slice(3);
  const isLoading =
    agencyCatalogQuery.isLoading ||
    (colorThemesEnabled && activeThemeQuery.isLoading) ||
    (iconThemesEnabled && activeIconQuery.isLoading) ||
    (colorThemesEnabled && colorThemesQuery.isLoading) ||
    (iconThemesEnabled && iconThemesQuery.isLoading) ||
    (skillsEnabled && skillCatalogQuery.isLoading);
  const hasBlockingLoadError = agencyCatalogQuery.isError && items.length === 0;
  const nativeMarketplaceDegraded = appearanceEnabled && agencyCatalogQuery.isError && items.length > 0;

  const handlePreview = (item: MarketItem) => {
    setInstallError(null);
    setPreviewItem(item);
  };

  const handleInstall = (item: ListingSummary) => {
    setInstallError(null);
    const marketItem = item as MarketItem;
    if (marketItem.appearanceThemeId) {
      if (marketItem.active) return;
      activateAppearanceTheme.mutate({ id: marketItem.appearanceThemeId });
      return;
    }
    if (marketItem.appearanceIconThemeId) {
      if (marketItem.active) return;
      activateAppearanceIcon.mutate({ id: marketItem.appearanceIconThemeId });
      return;
    }
    if (marketItem.skillCatalogRef) {
      if (marketItem.installed) return;
      installCatalogSkill.mutate({ ref: marketItem.skillCatalogRef });
      return;
    }
  };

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
          <select value={sort} onChange={(event) => setSort(event.target.value as SortId)} style={sortSelectStyle} aria-label="Ordenar marketplace">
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
          <div style={{ color: 'var(--lk-err)', fontSize: 12.5, padding: 32, textAlign: 'center' }}>Erro ao carregar o marketplace.</div>
        )}
        {nativeMarketplaceDegraded && (
          <div style={{ color: 'var(--lk-fg-3)', fontSize: 12.5, padding: '0 0 16px', textAlign: 'center' }}>
            Catálogo Lilka indisponível agora; exibindo extensões visuais externas disponíveis.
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
          isInstalling={activateAppearanceTheme.isPending || activateAppearanceIcon.isPending || installCatalogSkill.isPending}
          installError={installError}
          onClose={() => {
            if (!activateAppearanceTheme.isPending && !activateAppearanceIcon.isPending && !installCatalogSkill.isPending) {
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

function getListingTime(item: ListingSummary): number {
  const parsed = Date.parse(item.publishedAt ?? item.createdAt);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function getTrendingScore(item: ListingSummary): number {
  const ageDays = Math.max(1, (Date.now() - getListingTime(item)) / 86_400_000);
  return (item.downloadCount + 1) / Math.sqrt(ageDays);
}

function _toAppearanceMarketItems(extensions: Array<Record<string, unknown>>): MarketItem[] {
  return extensions.map((extension) => {
    const categories = Array.isArray(extension.categories) ? extension.categories.filter((value): value is string => typeof value === 'string') : [];
    const type = categories.includes('icon-theme') ? 'iconTheme' : 'theme';
    const publishedAt = typeof extension.publishedAt === 'string' ? extension.publishedAt : null;
    return {
      id: readString(extension.id, ''),
      sellerId: null,
      sellerName: readString(extension.publisher, sourceLabel(readAppearanceSource(extension.source))),
      sellerAvatarUrl: null,
      type,
      title: readString(extension.displayName, readString(extension.name, 'Appearance')),
      description: readString(extension.description, 'Extensão visual de tema ou iconografia importável como dados no Lilka.'),
      tags: [sourceLabel(readAppearanceSource(extension.source)), ...categories.map(categoryLabel)].slice(0, 10),
      price: 0,
      currency: 'usd',
      status: 'published',
      downloadCount: typeof extension.downloadCount === 'number' ? extension.downloadCount : 0,
      createdAt: publishedAt ?? new Date(0).toISOString(),
      publishedAt,
      appearanceExtensionId: readString(extension.id, ''),
      sourceLabel: sourceLabel(readAppearanceSource(extension.source)),
      installed: Boolean(extension.installed),
      installable: extension.installable !== false,
      installUnavailableReason: typeof extension.installUnavailableReason === 'string' ? extension.installUnavailableReason : undefined,
    };
  });
}

function toAgencyCatalogMarketItems(entries: Array<{ id: string; ref: string; name: string; description: string; type: string; downloadCount: number; tags: string[]; publisherId: string; price: number; currency: string; status: string }>): MarketItem[] {
  return entries.map((entry) => ({
    id: `catalog:${entry.id}`,
    sellerId: entry.publisherId,
    sellerName: 'Lilka Marketplace',
    sellerAvatarUrl: null,
    type: entry.type === 'agent' ? 'agent' : 'agency',
    title: entry.name,
    description: entry.description,
    tags: entry.tags.slice(0, 10),
    price: entry.price,
    currency: entry.currency,
    status: entry.status,
    downloadCount: entry.downloadCount,
    createdAt: new Date(0).toISOString(),
    publishedAt: null,
    sourceLabel: 'Lilka Marketplace',
    installable: true,
  }));
}

function toSkillCatalogMarketItems(skills: SkillCatalogResult[]): MarketItem[] {
  return skills.map((skill) => ({
    id: `skill-catalog:${skill.ref}`,
    sellerId: null,
    sellerName: sourceLabelFromSkillSource(skill.source),
    sellerAvatarUrl: null,
    type: 'skill',
    title: skill.name,
    description: skill.description,
    tags: [sourceLabelFromSkillSource(skill.source), skill.installed ? 'Instalada' : 'Catálogo'].slice(0, 10),
    price: 0,
    currency: 'usd',
    status: 'published',
    downloadCount: skill.usageCount ?? 0,
    createdAt: new Date(0).toISOString(),
    publishedAt: null,
    skillCatalogRef: skill.ref,
    sourceLabel: sourceLabelFromSkillSource(skill.source),
    installed: skill.installed,
    installable: true,
  }));
}

function toAvailableColorThemeItems(themes: ColorThemeManifest[], activeThemeId: string | null): MarketItem[] {
  return themes.map((theme) => ({
    id: `appearance-theme:${theme.id}`,
    sellerId: null,
    sellerName: sourceLabelFromExtensionId(theme.sourceExtensionId),
    sellerAvatarUrl: null,
    type: 'theme',
    title: theme.label,
    description: `Tema de cores disponível no Lilka. Origem: ${theme.sourceExtensionId}.`,
    tags: ['Disponível', sourceLabelFromExtensionId(theme.sourceExtensionId), 'aplicar'],
    price: 0,
    currency: 'usd',
    status: 'published',
    downloadCount: 0,
    createdAt: new Date(0).toISOString(),
    publishedAt: null,
    appearanceThemeId: theme.id,
    sourceLabel: sourceLabelFromExtensionId(theme.sourceExtensionId),
    installed: true,
    installable: true,
    active: theme.id === activeThemeId,
  }));
}

function toAvailableIconThemeItems(themes: IconThemeManifest[], activeIconThemeId: string | null): MarketItem[] {
  return themes.map((theme) => ({
    id: `appearance-icon-theme:${theme.id}`,
    sellerId: null,
    sellerName: sourceLabelFromExtensionId(theme.sourceExtensionId),
    sellerAvatarUrl: null,
    type: 'iconTheme',
    title: theme.label,
    description: `Tema de ícones disponível no Lilka. Aplica pastas, arquivos e extensões em Code e Cowork.`,
    tags: [
      'Disponível',
      sourceLabelFromExtensionId(theme.sourceExtensionId),
      theme.capabilities?.svg ? 'SVG' : null,
      theme.capabilities?.font ? 'font' : null,
      'Code',
      'Cowork',
    ].filter((tag): tag is string => Boolean(tag)),
    price: 0,
    currency: 'usd',
    status: 'published',
    downloadCount: 0,
    createdAt: new Date(0).toISOString(),
    publishedAt: null,
    appearanceIconThemeId: theme.id,
    sourceLabel: sourceLabelFromExtensionId(theme.sourceExtensionId),
    installed: true,
    installable: true,
    active: theme.id === activeIconThemeId,
  }));
}

function dedupeMarketItems(items: MarketItem[]): MarketItem[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

function sourceLabel(source: MarketplaceAppearanceExtension['source']): string {
  if (source === 'open-vsx') return 'Open VSX';
  if (source === 'lilka-marketplace') return 'Lilka Marketplace';
  if (source === 'local-catalog') return 'Catálogo Lilka';
  return 'VSIX';
}

function sourceLabelFromExtensionId(sourceExtensionId: string): string {
  if (sourceExtensionId.startsWith('open-vsx.')) return 'Open VSX';
  if (sourceExtensionId.startsWith('lilka-marketplace:')) return 'Lilka Marketplace';
  if (sourceExtensionId.startsWith('lilka-local:')) return 'Lilka Local';
  if (sourceExtensionId.startsWith('lilka.')) return 'Catálogo Lilka';
  return sourceExtensionId;
}

function categoryLabel(category: string): string {
  if (category === 'icon-theme') return 'ícones';
  return 'tema';
}

function readString(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value : fallback;
}

function readStringRecord(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function readAppearanceSource(value: unknown): MarketplaceAppearanceExtension['source'] {
  return value === 'open-vsx' || value === 'lilka-marketplace' || value === 'local-catalog' || value === 'vsix' ? value : 'local-catalog';
}

function sourceLabelFromSkillSource(source: SkillCatalogResult['source']): string {
  if (source === 'installed') return 'Instalada';
  if (source === 'lilka-marketplace') return 'Lilka Marketplace';
  if (source === 'skills-sh') return 'skills.sh';
  if (source === 'huggingface') return 'Hugging Face';
  return 'SkillRegistry';
}

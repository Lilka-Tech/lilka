import { Store } from 'lucide-react';
import type { CSSProperties } from 'react';
import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { trpc } from '@/client/lilka/service';
import type { ListingSummary } from '@/server/lilka/marketplace-proxy/domain/dtos/marketplace.dto';
import { FeatureCard } from './FeatureCard';
import { MarketCard } from './MarketCard';
import { MarketplacePreviewDialog } from './MarketplacePreviewDialog';
import { MarketplacePublishDialog } from './MarketplacePublishDialog';

type FilterId = 'all' | 'agent' | 'agency' | 'skill' | 'theme' | 'iconTheme';
type SortId = 'recent' | 'trending' | 'famous';

const heroStyle: CSSProperties = {
  padding: '28px 32px 24px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
};

const filterBarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  padding: '12px 32px',
  borderBottom: '1px solid var(--lk-border)',
  flexWrap: 'wrap',
};

const sortSelectStyle: CSSProperties = {
  ...inputStyle,
  width: 178,
  paddingLeft: 30,
  paddingRight: 28,
  appearance: 'none',
  cursor: 'pointer',
};

const gridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
  gap: 14,
};

const featuredRowStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '2fr 1fr 1fr',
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
  const [previewItem, setPreviewItem] = useState<ListingSummary | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);

  const utils = trpc.useUtils();

  const listingsQuery = trpc.marketplaceRouter.listListings.useQuery({
    page: 1,
    limit: 24,
    type: filter === 'all' ? undefined : filter,
  });

  const installPackage = trpc.marketplaceRouter.installPackage.useMutation({
    onSuccess: () => {
      utils.marketplaceRouter.listListings.invalidate();
      setInstallError(null);
      setPreviewItem(null);
    },
    onError: (error) => {
      setInstallError(error.message ?? 'Erro ao instalar pacote pelo marketplace.');
    },
  });

  const items: ListingSummary[] = useMemo(() => {
    const data = listingsQuery.data?.listings ?? [];
    const q = search.trim().toLowerCase();
    const filtered = q ? data.filter((i) => i.title.toLowerCase().includes(q)) : data;
    const sorted = [...filtered];
    if (sort === 'famous') {
      sorted.sort((a, b) => b.downloadCount - a.downloadCount || a.title.localeCompare(b.title));
    } else if (sort === 'trending') {
      sorted.sort((a, b) => getTrendingScore(b) - getTrendingScore(a) || getListingTime(b) - getListingTime(a) || a.title.localeCompare(b.title));
    } else {
      sorted.sort((a, b) => getListingTime(b) - getListingTime(a) || a.title.localeCompare(b.title));
    }
    return sorted;
  }, [listingsQuery.data, search, sort]);

  const featured = items.slice(0, 3);
  const rest = items.slice(3);

  const handlePreview = (item: ListingSummary) => {
    setInstallError(null);
    setPreviewItem(item);
  };

  const handleInstall = (item: ListingSummary) => {
    setInstallError(null);
    installPackage.mutate({ listingId: item.id });
  };

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
      <div style={heroStyle}>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 24 }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 10.5, textTransform: 'uppercase', letterSpacing: 0.6, color: 'var(--lk-fg-4)', fontWeight: 600, marginBottom: 6 }}>
              Marketplace
            </div>
            <h1 style={{ fontSize: 26, fontWeight: 600, letterSpacing: -0.4, margin: 0, lineHeight: 1.2 }}>Agentes, agências e skills prontos pra rodar</h1>
            <div style={{ fontSize: 13, color: 'var(--lk-fg-3)', marginTop: 6, maxWidth: 520 }}>Instale em um clique. Use direto ou customize.</div>
          </div>
          <div style={{ display: 'flex', gap: 14, fontFamily: 'var(--lk-ff-mono)' }}>
            <MStat n={String(items.filter((i) => i.type === 'agent').length)} l="agentes" />
            <MStat n={String(items.filter((i) => i.type === 'agency').length)} l="agências" />
            <MStat n={String(items.filter((i) => i.type === 'skill').length)} l="skills" />
            <MStat n={String(items.filter((i) => i.type === 'theme' || i.type === 'iconTheme').length)} l="visual" />
            <MStat n={String(items.reduce((s, i) => s + i.downloadCount, 0))} l="instalações" />
          </div>
          <Button variant="primary" leftIcon={<Icon name="Plus" size="sm" />} onClick={() => setPublishOpen(true)}>
            Publicar
          </Button>
        </div>
      </div>

      <div style={filterBarStyle}>
        <div
          style={{
            display: 'flex',
            gap: 4,
            background: 'var(--lk-bg-2)',
            padding: 2,
            borderRadius: 6,
            border: '1px solid var(--lk-border)',
          }}
        >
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
        <div style={{ flex: 1 }} />
        <div style={{ position: 'relative', width: 240 }}>
          <Icon name="Search" size="sm" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }} />
          <input placeholder="Filtrar por nome…" value={search} onChange={(e) => setSearch(e.target.value)} style={{ ...inputStyle, paddingLeft: 30 }} />
        </div>
        <div style={{ position: 'relative' }}>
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
        {listingsQuery.isLoading && <div style={{ color: 'var(--lk-fg-3)', fontSize: 12.5, padding: 32, textAlign: 'center' }}>Carregando listings…</div>}
        {listingsQuery.isError && (
          <div style={{ color: 'var(--lk-err)', fontSize: 12.5, padding: 32, textAlign: 'center' }}>Erro ao carregar o marketplace.</div>
        )}

        {featured.length > 0 && (
          <>
            <div style={sectionLabelStyle}>
              <Icon name="Star" size="sm" /> Destaques da semana
            </div>
            <div style={featuredRowStyle}>
              {featured[0] && <FeatureCard item={featured[0]} onOpen={handlePreview} onInstall={handleInstall} />}
              {featured[1] && <MarketCard item={featured[1]} compact onOpen={handlePreview} />}
              {featured[2] && <MarketCard item={featured[2]} compact onOpen={handlePreview} />}
            </div>
          </>
        )}

        <div style={{ ...sectionLabelStyle, marginBottom: 12 }}>Todos ({items.length})</div>
        {items.length === 0 && !listingsQuery.isLoading && (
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
            <MarketCard key={it.id} item={it} onOpen={handlePreview} />
          ))}
        </div>
      </div>

      {publishOpen && <MarketplacePublishDialog onClose={() => setPublishOpen(false)} />}
      {previewItem && (
        <MarketplacePreviewDialog
          item={previewItem}
          isInstalling={installPackage.isPending}
          installError={installError}
          onClose={() => {
            if (!installPackage.isPending) {
              setInstallError(null);
              setPreviewItem(null);
            }
          }}
          onInstall={handleInstall}
        />
      )}
    </div>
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

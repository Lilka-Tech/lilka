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
import { MarketplacePublishDialog } from './MarketplacePublishDialog';

type FilterId = 'all' | 'agent' | 'agency';
type SortId = 'recent' | 'popular';

const heroStyle: CSSProperties = {
  padding: '28px 32px 24px',
  borderBottom: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
};

const filterBarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '12px 32px',
  borderBottom: '1px solid var(--lk-border)',
  flexWrap: 'wrap',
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

  const listingsQuery = trpc.marketplaceRouter.listListings.useQuery({
    page: 1,
    limit: 24,
    type: filter === 'all' ? undefined : filter,
  });

  const items: ListingSummary[] = useMemo(() => {
    const data = listingsQuery.data?.listings ?? [];
    const q = search.trim().toLowerCase();
    const filtered = q ? data.filter((i) => i.title.toLowerCase().includes(q) || i.description.toLowerCase().includes(q)) : data;
    const sorted = [...filtered];
    if (sort === 'popular') {
      sorted.sort((a, b) => b.downloadCount - a.downloadCount || a.title.localeCompare(b.title));
    } else {
      sorted.sort((a, b) => {
        const bTime = Date.parse(b.publishedAt ?? b.createdAt);
        const aTime = Date.parse(a.publishedAt ?? a.createdAt);
        return bTime - aTime;
      });
    }
    return sorted;
  }, [listingsQuery.data, search, sort]);

  const featured = items.slice(0, 3);
  const rest = items.slice(3);

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
      <div style={heroStyle}>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 24 }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 10.5, textTransform: 'uppercase', letterSpacing: 0.6, color: 'var(--lk-fg-4)', fontWeight: 600, marginBottom: 6 }}>
              Marketplace
            </div>
            <h1 style={{ fontSize: 26, fontWeight: 600, letterSpacing: -0.4, margin: 0, lineHeight: 1.2 }}>Agentes e agências prontos pra rodar</h1>
            <div style={{ fontSize: 13, color: 'var(--lk-fg-3)', marginTop: 6, maxWidth: 520 }}>Instale em um clique. Use direto ou customize.</div>
          </div>
          <div style={{ display: 'flex', gap: 14, fontFamily: 'var(--lk-ff-mono)' }}>
            <MStat n={String(items.filter((i) => i.type === 'agent').length)} l="agentes" />
            <MStat n={String(items.filter((i) => i.type === 'agency').length)} l="agências" />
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
            gap: 2,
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
          ].map((t) => {
            const active = filter === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setFilter(t.id)}
                style={{
                  padding: '4px 12px',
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
          <input placeholder="Buscar no marketplace…" value={search} onChange={(e) => setSearch(e.target.value)} style={{ ...inputStyle, paddingLeft: 30 }} />
        </div>
        <Button
          size="sm"
          variant={sort === 'popular' ? 'accent' : 'default'}
          leftIcon={<Icon name="Sliders" size="sm" />}
          onClick={() => setSort((current) => (current === 'popular' ? 'recent' : 'popular'))}
          aria-pressed={sort === 'popular'}
        >
          Populares
        </Button>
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
              {featured[0] && <FeatureCard item={featured[0]} />}
              {featured[1] && <MarketCard item={featured[1]} compact />}
              {featured[2] && <MarketCard item={featured[2]} compact />}
            </div>
          </>
        )}

        <div style={{ ...sectionLabelStyle, marginBottom: 12 }}>Todos ({items.length})</div>
        {items.length === 0 && !listingsQuery.isLoading && (
          <EmptyState
            icon={Store}
            title="Marketplace vazio"
            description="Nenhum listing encontrado. Ajuste os filtros, ou rode `bun run seed` em dev para popular com conteúdo de exemplo."
          />
        )}
        <div style={gridStyle}>
          {rest.map((it) => (
            <MarketCard key={it.id} item={it} />
          ))}
        </div>
      </div>

      {publishOpen && <MarketplacePublishDialog onClose={() => setPublishOpen(false)} />}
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

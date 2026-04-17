import type React from 'react';
import { useMemo, useState } from 'react';
import { FormField } from '@/client/lilka/components/molecules/FormField';
import { Button } from '@/client/lilka/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/client/lilka/components/ui/dialog';
import { Icon } from '@/client/lilka/components/ui/icon';
import { cn } from '@/client/lilka/lib/utils';
import { trpc } from '@/client/lilka/service';
import { PublishModal } from './PublishModal';

type ListingType = 'agency' | 'agent' | 'skill' | 'all';

const TYPE_FILTERS: { value: ListingType; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'agency', label: 'Agencies' },
  { value: 'agent', label: 'Agents' },
  { value: 'skill', label: 'Skills' },
];

const typeLabel = (t: string) => {
  if (t === 'agency') return 'Agency';
  if (t === 'agent') return 'Agent';
  if (t === 'skill') return 'Skill';
  return t;
};

const formatCount = (n: number): string => {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
};

/**
 * Editorial marketplace browser.
 *
 * Proxies the standalone marketplace server via `trpc.marketplaceRouter.*`.
 * Ships browse + search + detail + install, plus a "Publicar" entry point
 * that opens `PublishModal` for the select-entity → fill-details → publish
 * flow (exports a local agency/agent/skill via `packageRouter.*` and POSTs
 * it through `marketplaceRouter.publishListing`).
 */
export const MarketplaceDashboard: React.FC = () => {
  const [typeFilter, setTypeFilter] = useState<ListingType>('all');
  const [searchInput, setSearchInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [selectedListingId, setSelectedListingId] = useState<string | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);

  const listingsQuery = trpc.marketplaceRouter.listListings.useQuery(
    {
      page: 1,
      limit: 50,
      type: typeFilter === 'all' ? undefined : typeFilter,
    },
    {
      enabled: activeQuery.length === 0,
      staleTime: 30_000,
    },
  );

  const searchQuery = trpc.marketplaceRouter.searchListings.useQuery(
    {
      query: activeQuery,
      limit: 50,
      type: typeFilter === 'all' ? undefined : typeFilter,
    },
    {
      enabled: activeQuery.length > 0,
      staleTime: 15_000,
    },
  );

  const detailQuery = trpc.marketplaceRouter.getListing.useQuery(selectedListingId ?? '', {
    enabled: selectedListingId !== null,
    staleTime: 15_000,
  });

  const utils = trpc.useUtils();
  const [installState, setInstallState] = useState<{ status: 'idle' | 'installing' | 'done' | 'error'; message?: string }>({ status: 'idle' });

  const installMutation = trpc.marketplaceRouter.installPackage.useMutation({
    onMutate: () => {
      setInstallState({ status: 'installing' });
    },
    onSuccess: (result) => {
      const createdTotals = Object.entries(result.createdIds)
        .filter(([_, ids]) => ids.length > 0)
        .map(([kind, ids]) => `${ids.length} ${kind}`)
        .join(', ');
      setInstallState({
        status: 'done',
        message: createdTotals ? `Installed: ${createdTotals}` : 'Installed.',
      });
      utils.marketplaceRouter.listListings.invalidate();
    },
    onError: (err) => {
      setInstallState({ status: 'error', message: err.message });
    },
  });

  const effectiveQuery = activeQuery.length > 0 ? searchQuery : listingsQuery;
  const listings = effectiveQuery.data?.listings ?? [];
  const isLoading = effectiveQuery.isLoading;
  const error = effectiveQuery.error;

  const handleSearchSubmit = () => {
    setActiveQuery(searchInput.trim());
  };

  const handleClearSearch = () => {
    setSearchInput('');
    setActiveQuery('');
  };

  const openDetail = (listingId: string) => {
    setSelectedListingId(listingId);
    setInstallState({ status: 'idle' });
  };

  const closeDetail = () => {
    setSelectedListingId(null);
    setInstallState({ status: 'idle' });
  };

  const detail = detailQuery.data ?? null;

  const handleInstall = () => {
    if (!detail) return;
    installMutation.mutate({ listingId: detail.id });
  };

  const detailOpen = selectedListingId !== null;

  const emptyMessage = useMemo(() => {
    if (activeQuery.length > 0) return `Nothing matches “${activeQuery}” yet.`;
    if (typeFilter !== 'all') return `No ${typeLabel(typeFilter)} listings are published yet.`;
    return 'The marketplace is quiet. Published listings will appear here.';
  }, [activeQuery, typeFilter]);

  return (
    <div className="h-full overflow-y-auto bg-bg px-[var(--spacing-8)] py-[var(--spacing-8)]">
      <div className="mx-auto flex max-w-[1200px] flex-col gap-[var(--spacing-6)]">
        <header className="flex flex-col gap-[var(--spacing-3)] md:flex-row md:items-start md:justify-between">
          <div className="flex flex-col gap-[var(--spacing-2)]">
            <h1 className="font-display text-[length:var(--text-3xl)] leading-[var(--leading-tight)] tracking-[-0.015em] text-fg">Marketplace</h1>
            <p className="font-editorial italic text-[length:var(--text-base)] leading-[var(--leading-snug)] text-fg-muted">
              Agencies, agents, and skills published by the community — installable into your local lilka in one click.
            </p>
          </div>
          <Button variant="primary" onClick={() => setPublishOpen(true)} data-testid="marketplace-publish-button" className="md:mt-[var(--spacing-1)]">
            <Icon name="upload" size={16} className="mr-[var(--spacing-2)]" />
            Publicar
          </Button>
        </header>

        <section className="flex flex-col gap-[var(--spacing-4)]">
          <div className="flex flex-col gap-[var(--spacing-3)] md:flex-row md:items-end md:gap-[var(--spacing-4)]">
            <div className="flex-1 [&>.lilka-form-field]:mb-0">
              <FormField
                label=""
                placeholder="Search listings (title, description, tags)"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSearchSubmit();
                }}
              />
            </div>
            <div className="flex gap-[var(--spacing-2)]">
              <Button variant="primary" onClick={handleSearchSubmit} disabled={searchInput.trim().length === 0}>
                Search
              </Button>
              {activeQuery.length > 0 && (
                <Button variant="outline" onClick={handleClearSearch}>
                  Clear
                </Button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-[var(--spacing-2)]">
            {TYPE_FILTERS.map((filter) => {
              const active = typeFilter === filter.value;
              return (
                <button
                  key={filter.value}
                  type="button"
                  onClick={() => setTypeFilter(filter.value)}
                  className={cn(
                    'inline-flex items-center rounded-[var(--radius-sm)] border px-[var(--spacing-3)] py-[var(--spacing-1)] text-[length:var(--text-sm)]',
                    'transition-[background,border-color,color] duration-[var(--dur-fast)] ease-[var(--ease-out)]',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-hex)] focus-visible:ring-offset-2 focus-visible:ring-offset-bg',
                    active
                      ? 'border-[var(--accent-hex)] bg-accent/15 text-fg'
                      : 'border-[var(--border-hex)] bg-surface text-fg-muted hover:border-[var(--accent-hex)] hover:text-fg',
                  )}
                  aria-pressed={active}
                >
                  {filter.label}
                </button>
              );
            })}
          </div>
        </section>

        <section aria-live="polite">
          {isLoading && (
            <div className="flex flex-col items-center gap-[var(--spacing-2)] py-[var(--spacing-10)] text-fg-muted">
              <span className="h-2 w-20 animate-pulse rounded-full bg-[var(--border-hex)]" />
              <span className="font-editorial text-[length:var(--text-sm)] italic">Loading listings&hellip;</span>
            </div>
          )}

          {!isLoading && error && (
            <div className="rounded-[var(--radius-md)] border border-[var(--error)]/40 bg-[var(--error)]/5 p-[var(--spacing-4)] text-[length:var(--text-sm)] text-[var(--error)]">
              Could not reach the marketplace. {error.message}
            </div>
          )}

          {!isLoading && !error && listings.length === 0 && (
            <div className="flex flex-col items-center gap-[var(--spacing-3)] rounded-[var(--radius-lg)] border border-dashed border-[var(--border-hex)] bg-surface-container-high p-[var(--spacing-8)] text-center">
              <Icon name="package" size={32} className="text-fg-subtle" />
              <p className="font-editorial italic text-[length:var(--text-base)] text-fg-muted">{emptyMessage}</p>
            </div>
          )}

          {!isLoading && !error && listings.length > 0 && (
            <div className="grid gap-[var(--spacing-4)] [grid-template-columns:repeat(auto-fill,minmax(280px,1fr))]">
              {listings.map((listing) => (
                <button
                  key={listing.id}
                  type="button"
                  onClick={() => openDetail(listing.id)}
                  className={cn(
                    'group flex flex-col gap-[var(--spacing-3)] rounded-[var(--radius-lg)] border border-[var(--border-hex)] bg-surface p-[var(--spacing-4)] text-left',
                    'transition-[background,border-color,transform] duration-[var(--dur-fast)] ease-[var(--ease-out)]',
                    'hover:-translate-y-[1px] hover:border-[var(--accent-hex)] hover:bg-surface-container-high',
                    'focus-visible:outline-none focus-visible:border-[var(--accent-hex)] focus-visible:ring-2 focus-visible:ring-[var(--accent-hex)] focus-visible:ring-offset-2 focus-visible:ring-offset-bg',
                  )}
                >
                  <div className="flex items-center justify-between gap-[var(--spacing-2)]">
                    <span className="rounded-[var(--radius-sm)] border border-[var(--border-hex)] bg-surface-container-high px-[var(--spacing-2)] py-[0.1rem] font-mono text-[length:var(--text-xs)] uppercase tracking-wider text-fg-muted">
                      {typeLabel(listing.type)}
                    </span>
                    <span className="font-mono text-[length:var(--text-xs)] text-fg-subtle">{formatCount(listing.downloadCount)} installs</span>
                  </div>
                  <h2 className="font-display text-[length:var(--text-lg)] leading-[var(--leading-tight)] tracking-[-0.01em] text-fg">{listing.title}</h2>
                  <p className="font-editorial text-[length:var(--text-sm)] italic leading-[var(--leading-snug)] text-fg-muted line-clamp-3">
                    {listing.description}
                  </p>
                  <div className="mt-auto flex items-center gap-[var(--spacing-2)] pt-[var(--spacing-2)] text-[length:var(--text-xs)] text-fg-subtle">
                    <Icon name="user" size={12} />
                    <span>{listing.sellerName}</span>
                    {listing.tags.length > 0 && (
                      <span className="ml-auto truncate font-mono text-[length:var(--text-xs)]">
                        {listing.tags
                          .slice(0, 2)
                          .map((t) => `#${t}`)
                          .join(' ')}
                      </span>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>

      <Dialog
        open={detailOpen}
        onOpenChange={(open) => {
          if (!open) closeDetail();
        }}
      >
        <DialogContent className="max-w-[600px] border-[var(--border-hex)] bg-surface p-[var(--spacing-6)] shadow-md">
          {detailQuery.isLoading && !detail && (
            <div className="flex items-center gap-[var(--spacing-2)] py-[var(--spacing-6)] font-editorial italic text-fg-muted">Loading detail&hellip;</div>
          )}

          {detailQuery.error && (
            <div className="rounded-[var(--radius-md)] border border-[var(--error)]/40 bg-[var(--error)]/5 p-[var(--spacing-4)] text-[length:var(--text-sm)] text-[var(--error)]">
              Could not load listing: {detailQuery.error.message}
            </div>
          )}

          {detail && (
            <>
              <DialogHeader>
                <div className="mb-[var(--spacing-2)] flex items-center gap-[var(--spacing-2)]">
                  <span className="rounded-[var(--radius-sm)] border border-[var(--border-hex)] bg-surface-container-high px-[var(--spacing-2)] py-[0.1rem] font-mono text-[length:var(--text-xs)] uppercase tracking-wider text-fg-muted">
                    {typeLabel(detail.type)}
                  </span>
                  <span className="font-mono text-[length:var(--text-xs)] text-fg-subtle">{formatCount(detail.downloadCount)} installs</span>
                </div>
                <DialogTitle className="font-display text-[length:var(--text-2xl)] leading-[var(--leading-tight)] tracking-[-0.015em] text-fg">
                  {detail.title}
                </DialogTitle>
              </DialogHeader>

              <p className="font-editorial text-[length:var(--text-base)] italic leading-[var(--leading-snug)] text-fg-muted">{detail.description}</p>

              <dl className="grid grid-cols-2 gap-[var(--spacing-3)] border-t border-[var(--border-hex)] pt-[var(--spacing-4)] text-[length:var(--text-sm)]">
                <div>
                  <dt className="font-mono text-[length:var(--text-xs)] uppercase tracking-wider text-fg-subtle">Author</dt>
                  <dd className="mt-[var(--spacing-1)] text-fg">{detail.sellerName}</dd>
                </div>
                <div>
                  <dt className="font-mono text-[length:var(--text-xs)] uppercase tracking-wider text-fg-subtle">Published</dt>
                  <dd className="mt-[var(--spacing-1)] text-fg">{detail.publishedAt ? new Date(detail.publishedAt).toLocaleDateString() : '—'}</dd>
                </div>
                {detail.tags.length > 0 && (
                  <div className="col-span-2">
                    <dt className="font-mono text-[length:var(--text-xs)] uppercase tracking-wider text-fg-subtle">Tags</dt>
                    <dd className="mt-[var(--spacing-1)] flex flex-wrap gap-[var(--spacing-1)]">
                      {detail.tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-[var(--radius-sm)] border border-[var(--border-hex)] bg-surface-container-high px-[var(--spacing-2)] py-[0.1rem] font-mono text-[length:var(--text-xs)] text-fg-muted"
                        >
                          #{tag}
                        </span>
                      ))}
                    </dd>
                  </div>
                )}
              </dl>

              {installState.status === 'done' && installState.message && (
                <div className="rounded-[var(--radius-md)] border border-[var(--accent-hex)]/40 bg-accent/10 p-[var(--spacing-3)] text-[length:var(--text-sm)] text-fg">
                  {installState.message}
                </div>
              )}

              {installState.status === 'error' && installState.message && (
                <div className="rounded-[var(--radius-md)] border border-[var(--error)]/40 bg-[var(--error)]/5 p-[var(--spacing-3)] text-[length:var(--text-sm)] text-[var(--error)]">
                  {installState.message}
                </div>
              )}

              <DialogFooter>
                <DialogClose asChild>
                  <Button variant="outline">Close</Button>
                </DialogClose>
                <Button variant="primary" onClick={handleInstall} disabled={installState.status === 'installing' || installState.status === 'done'}>
                  {installState.status === 'installing' ? 'Installing…' : installState.status === 'done' ? 'Installed' : 'Install'}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <PublishModal open={publishOpen} onClose={() => setPublishOpen(false)} />
    </div>
  );
};

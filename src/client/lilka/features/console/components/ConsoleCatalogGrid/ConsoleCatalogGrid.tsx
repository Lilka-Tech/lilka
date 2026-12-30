import type { CSSProperties, ReactNode } from 'react';
import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { Stagger } from '@/client/lilka/components/motion';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './ConsoleCatalogGrid.module.css';
import { ConsoleCatalogGridSkeleton } from './ConsoleCatalogGridSkeleton';

export type ConsoleCatalogGridItem = {
  id: string;
  name: string;
  description?: string | null;
  meta?: string | null;
  icon?: IconName;
  iconNode?: ReactNode;
  badges?: ReactNode;
  footer?: ReactNode;
  searchableText?: string;
};

export type ConsoleCatalogGridSection = {
  title: string;
  items: ConsoleCatalogGridItem[];
};

export type ConsoleCatalogGridProps = {
  items?: ConsoleCatalogGridItem[];
  sections?: ConsoleCatalogGridSection[];
  isLoading?: boolean;
  errorMessage?: string | null;
  emptyTitle?: string;
  emptyDescription?: string;
  searchPlaceholder?: string;
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  toolbar?: ReactNode;
  onItemClick?: (id: string) => void;
  selectedId?: string | null;
  ariaLabel?: string;
  /** Skeleton card count while `isLoading` is true. */
  loadingSkeletonCount?: number;
  /** Staggered entry animation per card (off by default — poor fit for bulk-loaded catalogs). */
  staggerEntries?: boolean;
  /** When false, hides the built-in search field (toolbar-only or no toolbar row). */
  showSearch?: boolean;
};

function itemMatchesSearch(item: ConsoleCatalogGridItem, term: string): boolean {
  const haystack = `${item.name} ${item.description ?? ''} ${item.meta ?? ''} ${item.searchableText ?? ''}`.toLowerCase();
  return haystack.includes(term);
}

function filterItems(items: ConsoleCatalogGridItem[], term: string): ConsoleCatalogGridItem[] {
  if (!term) return items;
  return items.filter((item) => itemMatchesSearch(item, term));
}

function renderIcon(item: ConsoleCatalogGridItem) {
  if (item.iconNode) return item.iconNode;
  if (item.icon) {
    return (
      <Text as="span" tone="accent" className={styles.iconBubble}>
        <Icon name={item.icon} size="sm" />
      </Text>
    );
  }
  return null;
}

const DEFAULT_SECTION_LIMIT = 24;

function CatalogCard({
  item,
  interactive,
  selected,
  showMeta = true,
  onItemClick,
}: {
  item: ConsoleCatalogGridItem;
  interactive: boolean;
  selected: boolean;
  showMeta?: boolean;
  onItemClick?: (id: string) => void;
}) {
  const rowClassName = [styles.row, !showMeta ? styles.rowNoMeta : '', interactive ? styles.rowInteractive : '', selected ? styles.rowSelected : '']
    .filter(Boolean)
    .join(' ');

  const content = (
    <>
      <span className={styles.rowIdentity}>
        {renderIcon(item)}
        <span className={styles.rowName} title={item.name}>
          {item.name}
        </span>
      </span>
      {showMeta ? (
        <span className={styles.rowMeta} title={item.meta ?? undefined}>
          {item.meta ?? '—'}
        </span>
      ) : null}
      <span className={styles.rowDesc} title={item.description ?? undefined}>
        {item.description ?? ''}
      </span>
      <span className={styles.rowTail}>
        {item.badges}
        {item.footer}
      </span>
    </>
  );

  if (!interactive) {
    return (
      <article className={rowClassName} aria-label={item.name}>
        {content}
      </article>
    );
  }

  return (
    <button type="button" className={rowClassName} aria-label={item.name} aria-pressed={selected} onClick={() => onItemClick?.(item.id)}>
      {content}
    </button>
  );
}

export function ConsoleCatalogGrid({
  items = [],
  sections,
  isLoading = false,
  errorMessage = null,
  emptyTitle = uiText('console.no.items.found.ea7cf0'),
  emptyDescription = uiText('console.adjust.the.filters.or.create.a.new.item.feb959'),
  searchPlaceholder = uiText('components.search.f4b864'),
  searchValue,
  onSearchChange,
  toolbar,
  onItemClick,
  selectedId = null,
  ariaLabel = uiText('console.catalog.d92b81'),
  loadingSkeletonCount = 8,
  staggerEntries = false,
  showSearch = true,
}: ConsoleCatalogGridProps) {
  const [localSearch, setLocalSearch] = useState('');
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(() => new Set());
  const [expandedSections, setExpandedSections] = useState<Set<string>>(() => new Set());
  const search = searchValue ?? localSearch;
  const setSearch = onSearchChange ?? setLocalSearch;
  const term = search.trim().toLowerCase();
  const interactive = Boolean(onItemClick);

  const toggleSection = (title: string) => {
    setCollapsedSections((current) => {
      const next = new Set(current);
      if (next.has(title)) next.delete(title);
      else next.add(title);
      return next;
    });
  };

  const toggleExpandSection = (title: string) => {
    setExpandedSections((current) => {
      const next = new Set(current);
      if (next.has(title)) next.delete(title);
      else next.add(title);
      return next;
    });
  };

  const filteredSections = useMemo(() => {
    if (sections?.length) {
      return sections.map((section) => ({ ...section, items: filterItems(section.items, term) })).filter((section) => section.items.length > 0);
    }
    const filtered = filterItems(items, term);
    return filtered.length > 0 ? [{ title: '', items: filtered }] : [];
  }, [items, sections, term]);

  const totalCount = filteredSections.reduce((count, section) => count + section.items.length, 0);
  const staggerChildStyle: CSSProperties = { display: 'flex', flexDirection: 'column', height: '100%', minWidth: 0 };
  const renderSectionItems = (sectionItems: ConsoleCatalogGridItem[]) => {
    const hasMeta = sectionItems.some((item) => Boolean(item.meta));
    const cards = sectionItems.map((item) => (
      <CatalogCard key={item.id} item={item} interactive={interactive} selected={selectedId === item.id} showMeta={hasMeta} onItemClick={onItemClick} />
    ));
    if (staggerEntries) {
      return <Stagger childStyle={staggerChildStyle}>{cards}</Stagger>;
    }
    return cards;
  };

  return (
    <Stack role="region" gap={16} aria-label={ariaLabel}>
      {showSearch || toolbar ? (
        <div className={styles.toolbar}>
          {showSearch ? (
            <div className={styles.searchBox}>
              <Icon name="Search" size="sm" className={styles.searchIcon} />
              <input
                aria-label={searchPlaceholder}
                placeholder={searchPlaceholder}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                disabled={isLoading}
                className={styles.searchInput}
              />
            </div>
          ) : null}
          {toolbar ? <div className={styles.toolbarEnd}>{toolbar}</div> : null}
        </div>
      ) : null}

      {errorMessage ? (
        <InlineStatus tone="error" compact>
          {errorMessage}
        </InlineStatus>
      ) : null}

      {isLoading ? (
        <ConsoleCatalogGridSkeleton
          count={loadingSkeletonCount}
          showSearch={false}
          aria-label={ariaLabel ? `${ariaLabel} — ${uiText('components.loading.9e0a40')}` : uiText('components.loading.9e0a40')}
        />
      ) : null}

      {!isLoading &&
        filteredSections.map((section) => {
          // Collapsing only applies to titled provider groups. While searching,
          // sections stay expanded so matches are never hidden behind a
          // collapsed header.
          const collapsible = Boolean(section.title) && !term;
          const collapsed = collapsible && collapsedSections.has(section.title);
          const panelId = `console-catalog-section-${section.title}`;
          return (
            <section key={section.title || 'default'} className={styles.listCard}>
              {section.title ? (
                <div className={styles.sectionHeader}>
                  {collapsible ? (
                    <button
                      type="button"
                      onClick={() => toggleSection(section.title)}
                      aria-expanded={!collapsed}
                      aria-controls={panelId}
                      className={styles.sectionToggle}
                    >
                      <Icon name="ChevR" size="sm" className={styles.sectionChevron} style={{ transform: collapsed ? 'none' : 'rotate(90deg)' }} />
                      <h3 className={styles.sectionTitle}>{section.title}</h3>
                    </button>
                  ) : (
                    <h3 className={styles.sectionTitle}>{section.title}</h3>
                  )}
                </div>
              ) : null}
              {collapsed ? null : (
                <>
                  <div id={panelId} className={styles.grid}>
                    {renderSectionItems(term || expandedSections.has(section.title) ? section.items : section.items.slice(0, DEFAULT_SECTION_LIMIT))}
                  </div>
                  {!term && section.items.length > DEFAULT_SECTION_LIMIT ? (
                    <div className={styles.showMoreFooter}>
                      <button type="button" className={styles.showMoreBtn} onClick={() => toggleExpandSection(section.title)}>
                        {expandedSections.has(section.title)
                          ? uiText('console.catalog.showFewer')
                          : uiText('console.catalog.showAll', { count: section.items.length })}
                      </button>
                    </div>
                  ) : null}
                </>
              )}
            </section>
          );
        })}

      {!isLoading && !errorMessage && totalCount === 0 ? (
        <EmptyState
          icon="Grid"
          title={search ? uiText('code.no.results.44deb7') : emptyTitle}
          description={search ? uiText('components.adjust.your.search.70fbbd') : emptyDescription}
          density="panel"
        />
      ) : null}
    </Stack>
  );
}

export function ConsoleBackButton({ onClick, label = uiText('components.back.6da1db') }: { onClick: () => void; label?: string }) {
  return (
    <Button variant="ghost" size="sm" leftIcon={<Icon name="ChevL" size="sm" />} onClick={onClick}>
      {label}
    </Button>
  );
}

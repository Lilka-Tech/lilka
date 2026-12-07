import type { CSSProperties, ReactNode } from 'react';
import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { Stagger } from '@/client/lilka/components/motion';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import {
  consoleCatalogCardDescStyle,
  consoleCatalogCardFooterStyle,
  consoleCatalogCardHeaderStyle,
  consoleCatalogCardInteractiveStyle,
  consoleCatalogCardMetaStyle,
  consoleCatalogCardStyle,
  consoleCatalogCardTitleRowStyle,
  consoleCatalogCardTitleStyle,
  consoleCatalogGridStyle,
  consoleCatalogSectionTitleStyle,
  consoleCatalogToolbarStyle,
} from '@/client/lilka/features/console/consoleViewLayout';
import { t as uiText } from '@/client/lilka/i18n';
import { ConsoleCatalogGridSkeleton } from './ConsoleCatalogGridSkeleton';
import { Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';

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
      <Text
        as="span" tone="accent" style={{
          flexShrink: 0,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: 28,
          height: 28,
          borderRadius: 8,
          background: 'var(--lk-bg-2)',
          border: '1px solid var(--lk-border)',
        }}
      >
        <Icon name={item.icon} size="sm" />
      </Text>
    );
  }
  return null;
}

function CatalogCard({
  item,
  interactive,
  selected,
  onItemClick,
}: {
  item: ConsoleCatalogGridItem;
  interactive: boolean;
  selected: boolean;
  onItemClick?: (id: string) => void;
}) {
  const cardStyle: CSSProperties = interactive
    ? {
        ...consoleCatalogCardInteractiveStyle,
        border: selected ? '1px solid var(--lk-accent)' : consoleCatalogCardInteractiveStyle.border,
        boxShadow: selected ? 'var(--lk-sh-1)' : undefined,
        background: selected ? 'var(--lk-bg-2)' : consoleCatalogCardInteractiveStyle.background,
      }
    : consoleCatalogCardStyle;

  const body = (
    <>
      <div style={consoleCatalogCardHeaderStyle}>
        {renderIcon(item)}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ ...consoleCatalogCardTitleRowStyle, flexWrap: item.badges ? 'wrap' : 'nowrap' }}>
            <div style={{ ...consoleCatalogCardTitleStyle, flexBasis: item.badges ? '100%' : 0 }} title={item.name}>
              {item.name}
            </div>
            {item.badges ? <div style={{ minWidth: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4 }}>{item.badges}</div> : null}
          </div>
          {item.meta ? <div style={consoleCatalogCardMetaStyle}>{item.meta}</div> : null}
        </div>
      </div>
      {item.description ? <p style={consoleCatalogCardDescStyle}>{item.description}</p> : null}
      {item.footer ? <div style={{ ...consoleCatalogCardFooterStyle, justifyContent: 'flex-end' }}>{item.footer}</div> : null}
    </>
  );

  if (!interactive) {
    return (
      <article style={cardStyle} aria-label={item.name}>
        {body}
      </article>
    );
  }

  return (
    <button type="button" style={cardStyle} aria-label={item.name} aria-pressed={selected} onClick={() => onItemClick?.(item.id)}>
      {body}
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

  const filteredSections = useMemo(() => {
    if (sections?.length) {
      return sections.map((section) => ({ ...section, items: filterItems(section.items, term) })).filter((section) => section.items.length > 0);
    }
    return [{ title: '', items: filterItems(items, term) }];
  }, [items, sections, term]);

  const totalCount = filteredSections.reduce((count, section) => count + section.items.length, 0);
  const staggerChildStyle: CSSProperties = { display: 'flex', flexDirection: 'column', height: '100%', minWidth: 0 };

  const renderSectionItems = (sectionItems: ConsoleCatalogGridItem[]) => {
    const cards = sectionItems.map((item) => (
      <CatalogCard key={item.id} item={item} interactive={interactive} selected={selectedId === item.id} onItemClick={onItemClick} />
    ));
    if (staggerEntries) {
      return <Stagger childStyle={staggerChildStyle}>{cards}</Stagger>;
    }
    return cards;
  };

  return (
    <Stack role="region" gap={16} aria-label={ariaLabel}>
      {showSearch || toolbar ? (
        <div style={consoleCatalogToolbarStyle}>
          {showSearch ? (
            <div style={{ position: 'relative', flex: '1 1 240px' }}>
              <Icon name="Search" size="sm" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }} />
              <input
                aria-label={searchPlaceholder}
                placeholder={searchPlaceholder}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                disabled={isLoading}
                style={{ ...inputStyle, paddingLeft: 28, width: '100%', opacity: isLoading ? 0.6 : 1 }}
              />
            </div>
          ) : null}
          {toolbar}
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
            <Stack key={section.title || 'default'} as="section" gap={10}>
              {section.title ? (
                collapsible ? (
                  <button
                    type="button"
                    onClick={() => toggleSection(section.title)}
                    aria-expanded={!collapsed}
                    aria-controls={panelId}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      cursor: 'pointer',
                      textAlign: 'left',
                      fontFamily: 'var(--lk-ff)',
                    }}
                  >
                    <Icon
                      name="ChevR"
                      size="sm"
                      style={{ color: 'var(--lk-fg-3)', flexShrink: 0, transform: collapsed ? 'none' : 'rotate(90deg)', transition: 'transform 0.12s' }}
                    />
                    <h3 style={{ ...consoleCatalogSectionTitleStyle, margin: 0 }}>{section.title}</h3>
                  </button>
                ) : (
                  <h3 style={consoleCatalogSectionTitleStyle}>{section.title}</h3>
                )
              ) : null}
              {collapsed ? null : (
                <div id={panelId} style={consoleCatalogGridStyle}>
                  {renderSectionItems(section.items)}
                </div>
              )}
            </Stack>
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

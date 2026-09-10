import type { CSSProperties, ReactNode } from 'react';
import { useMemo, useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { inputStyle } from '@/client/lilka/components/molecules/inputStyle';
import { EmptyState } from '@/client/lilka/components/ui/empty-state';
import { InlineStatus } from '@/client/lilka/components/ui/inline-status';
import {
  consoleCatalogCardDescStyle,
  consoleCatalogCardFooterStyle,
  consoleCatalogCardHeaderStyle,
  consoleCatalogCardInteractiveStyle,
  consoleCatalogCardMetaStyle,
  consoleCatalogCardStyle,
  consoleCatalogCardTitleStyle,
  consoleCatalogGridStyle,
  consoleCatalogSectionTitleStyle,
  consoleCatalogToolbarStyle,
} from '@/client/lilka/features/console/consoleViewLayout';
import { t as uiText } from '@/client/lilka/i18n';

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
  if (item.icon) return <Icon name={item.icon} size="sm" style={{ color: 'var(--lk-accent)', flexShrink: 0 }} />;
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
      }
    : consoleCatalogCardStyle;

  const body = (
    <>
      <div style={consoleCatalogCardHeaderStyle}>
        {renderIcon(item)}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div style={consoleCatalogCardTitleStyle}>{item.name}</div>
            {item.badges}
          </div>
          {item.meta ? <div style={consoleCatalogCardMetaStyle}>{item.meta}</div> : null}
        </div>
      </div>
      {item.description ? <p style={{ ...consoleCatalogCardDescStyle, margin: 0 }}>{item.description}</p> : null}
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
}: ConsoleCatalogGridProps) {
  const [localSearch, setLocalSearch] = useState('');
  const search = searchValue ?? localSearch;
  const setSearch = onSearchChange ?? setLocalSearch;
  const term = search.trim().toLowerCase();
  const interactive = Boolean(onItemClick);

  const filteredSections = useMemo(() => {
    if (sections?.length) {
      return sections.map((section) => ({ ...section, items: filterItems(section.items, term) })).filter((section) => section.items.length > 0);
    }
    return [{ title: '', items: filterItems(items, term) }];
  }, [items, sections, term]);

  const totalCount = filteredSections.reduce((count, section) => count + section.items.length, 0);

  return (
    <div role="region" style={{ display: 'flex', flexDirection: 'column', gap: 16 }} aria-label={ariaLabel}>
      <div style={consoleCatalogToolbarStyle}>
        <div style={{ position: 'relative', flex: '1 1 240px' }}>
          <Icon name="Search" size="sm" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--lk-fg-3)' }} />
          <input
            aria-label={searchPlaceholder}
            placeholder={searchPlaceholder}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            style={{ ...inputStyle, paddingLeft: 28, width: '100%' }}
          />
        </div>
        {toolbar}
      </div>

      {errorMessage ? (
        <InlineStatus tone="error" compact>
          {errorMessage}
        </InlineStatus>
      ) : null}
      {isLoading ? <InlineStatus compact>{uiText('components.loading.9e0a40')}</InlineStatus> : null}

      {!isLoading &&
        filteredSections.map((section) => (
          <section key={section.title || 'default'} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {section.title ? <h3 style={consoleCatalogSectionTitleStyle}>{section.title}</h3> : null}
            <div style={consoleCatalogGridStyle}>
              {section.items.map((item) => (
                <CatalogCard key={item.id} item={item} interactive={interactive} selected={selectedId === item.id} onItemClick={onItemClick} />
              ))}
            </div>
          </section>
        ))}

      {!isLoading && !errorMessage && totalCount === 0 ? (
        <EmptyState
          icon="Grid"
          title={search ? uiText('code.no.results.44deb7') : emptyTitle}
          description={search ? uiText('components.adjust.your.search.70fbbd') : emptyDescription}
          density="panel"
        />
      ) : null}
    </div>
  );
}

export function ConsoleBackButton({ onClick, label = uiText('components.back.6da1db') }: { onClick: () => void; label?: string }) {
  return (
    <Button variant="ghost" size="sm" leftIcon={<Icon name="ChevL" size="sm" />} onClick={onClick}>
      {label}
    </Button>
  );
}

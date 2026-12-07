import type { CSSProperties, ReactNode } from 'react';
import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './editorialShells.module.css';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';

// --- Styles ---

const explorerStyle: CSSProperties = {
  width: 240,
  minWidth: 200,
  maxWidth: 320,
  display: 'flex',
  flexDirection: 'column',
  borderRight: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  overflow: 'hidden',
  flexShrink: 0,
};

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '12px 14px 8px',
  gap: 8,
  flexShrink: 0,
};

const headerTitleStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
};

const countBadgeStyle: CSSProperties = {
  background: 'var(--lk-bg-2)',
  borderRadius: 4,
  padding: '1px 5px',
};

const searchWrapStyle: CSSProperties = {
  padding: '0 14px 10px',
  flexShrink: 0,
};

const searchInputStyle: CSSProperties = {
  width: '100%',
  height: 30,
  border: '1px solid var(--lk-border)',
  borderRadius: 6,
  background: 'var(--lk-bg-2)',
  color: 'var(--lk-fg)',
  padding: '0 10px 0 30px',
  fontSize: 12,
  boxSizing: 'border-box',
};

const searchIconStyle: CSSProperties = {
  position: 'absolute',
  left: 8,
  top: '50%',
  transform: 'translateY(-50%)',
  pointerEvents: 'none',
  color: 'var(--lk-fg-3)',
};

const listStyle: CSSProperties = {
  flex: 1,
  overflowY: 'auto',
  overflowX: 'hidden',
  padding: '0 8px 12px',
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
};

// --- Types ---

export interface ResourceExplorerProps {
  title: string;
  icon?: string;
  count?: number;
  searchPlaceholder?: string;
  search?: string;
  onSearchChange?: (value: string) => void;
  onCreateClick?: () => void;
  createLabel?: string;
  ariaLabel?: string;
  /** Custom header actions to render beside the title. */
  headerActions?: ReactNode;
  controls?: ReactNode;
  showSearch?: boolean;
  variant?: 'default' | 'editorial';
  children: ReactNode;
}

// --- Component ---

export function ResourceExplorer({
  title,
  icon,
  count,
  searchPlaceholder = uiText('components.search.f4b864'),
  search: controlledSearch,
  onSearchChange,
  onCreateClick,
  createLabel = uiText('components.create.af3d3c'),
  ariaLabel,
  headerActions,
  controls,
  showSearch = true,
  variant = 'default',
  children,
}: ResourceExplorerProps) {
  const editorial = variant === 'editorial';
  const [internalSearch, setInternalSearch] = useState('');
  const search = controlledSearch ?? internalSearch;
  const handleSearchChange = onSearchChange ?? setInternalSearch;

  return (
    <aside
      style={editorial ? { ...explorerStyle, width: undefined, minWidth: undefined, maxWidth: undefined, background: undefined } : explorerStyle}
      className={editorial ? styles.explorer : undefined}
      aria-label={ariaLabel ?? `Explorer: ${title}`}
      data-resource-explorer
    >
      <div style={editorial ? { ...headerStyle, padding: undefined } : headerStyle} className={editorial ? styles.explorerHeader : undefined}>
        <Text as="span" size={12} weight={700} tone="secondary" style={headerTitleStyle} className={editorial ? styles.explorerTitle : undefined}>
          {icon && <Icon name={icon as IconName} size="sm" />}
          {title}
          {count !== undefined && (
            <Text as="span" size={10} weight={600} tone="muted" style={countBadgeStyle} className={editorial ? styles.explorerCount : undefined}>
              {count}
            </Text>
          )}
        </Text>
        <Inline gap={4} align="center">
          {headerActions}
          {onCreateClick && (
            <Button variant="ghost" size="sm" iconOnly onClick={onCreateClick} aria-label={createLabel} style={{ height: 26, width: 26 }}>
              <Icon name="Plus" size="sm" />
            </Button>
          )}
        </Inline>
      </div>

      {controls && <div className={editorial ? styles.explorerControls : undefined}>{controls}</div>}

      {showSearch && (
        <div style={editorial ? { ...searchWrapStyle, padding: undefined } : searchWrapStyle} className={editorial ? styles.searchWrap : undefined}>
          <div style={{ position: 'relative' }}>
            <span style={searchIconStyle}>
              <Icon name="Search" size="sm" />
            </span>
            <input
              type="text"
              placeholder={searchPlaceholder}
              value={search}
              onChange={(e) => handleSearchChange(e.target.value)}
              style={editorial ? { ...searchInputStyle, height: undefined, background: undefined } : searchInputStyle}
              className={editorial ? styles.searchInput : undefined}
              aria-label={searchPlaceholder}
            />
          </div>
        </div>
      )}

      <div
        style={editorial ? { ...listStyle, padding: undefined } : listStyle}
        className={editorial ? styles.explorerList : undefined}
        role="group"
        aria-label={uiText('components.list.90850f', { value0: title })}
      >
        {children}
      </div>
    </aside>
  );
}

// --- Resource List Item ---

const itemStyle: CSSProperties = {
  width: '100%',
  minWidth: 0,
  boxSizing: 'border-box',
  border: '1px solid transparent',
  borderRadius: 8,
  padding: '10px 12px',
  display: 'flex',
  flexDirection: 'column',
  gap: 3,
  cursor: 'pointer',
  textAlign: 'left',
  fontFamily: 'var(--lk-ff)',
  color: 'var(--lk-fg)',
  background: 'transparent',
  transition: 'background 0.1s, border-color 0.1s',
};

const itemActiveStyle: CSSProperties = {
  background: 'var(--lk-panel)',
  border: '1px solid var(--lk-accent)',
  boxShadow: 'var(--lk-sh-1)',
};

const itemHoverStyle: CSSProperties = {
  background: 'var(--lk-bg-2)',
};

const itemNameStyle: CSSProperties = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const itemMetaStyle: CSSProperties = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const itemBadgeRowStyle: CSSProperties = {
  display: 'flex',
  gap: 4,
  marginTop: 2,
  flexWrap: 'wrap',
};

const badgeStyle: CSSProperties = {
  padding: '1px 6px',
  borderRadius: 4,
  background: 'var(--lk-bg-2)',
  border: '1px solid var(--lk-border)',
};

export interface ResourceListItemProps {
  id: string;
  name: string;
  description?: string | null;
  isActive: boolean;
  onSelect: (id: string) => void;
  badges?: string[];
  icon?: string;
  /** Additional inline content after badges. */
  trailing?: ReactNode;
  badge?: string;
  variant?: 'default' | 'editorial';
}

export function ResourceListItem({ id, name, description, isActive, onSelect, badges, icon, trailing, badge, variant = 'default' }: ResourceListItemProps) {
  const [hovered, setHovered] = useState(false);
  const editorial = variant === 'editorial';
  const priorityBadge = badge ?? badges?.[0];

  return (
    <button
      type="button"
      aria-pressed={isActive}
      onClick={() => onSelect(id)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={
        editorial
          ? { ...itemStyle, padding: undefined, border: undefined, background: undefined, boxShadow: undefined }
          : {
              ...itemStyle,
              ...(isActive ? itemActiveStyle : hovered ? itemHoverStyle : {}),
            }
      }
      className={editorial ? `${styles.resourceItem} ${isActive ? styles.resourceItemActive : ''}` : undefined}
    >
      {editorial ? (
        <span className={styles.resourceRow}>
          <span className={styles.resourceGlyph}>{icon ? <Icon name={icon as IconName} size="sm" /> : <Icon name="File" size="sm" />}</span>
          <span className={styles.resourceCopy}>
            <Text as="span" size={13} weight={600} leading={1.35} style={itemNameStyle} title={name || uiText('components.unnamed.54e5aa')}>
              {name || uiText('components.unnamed.54e5aa')}
            </Text>
            <span className={styles.resourceMetaRow}>
              {description && (
                <Text as="span" size={11} tone="muted" leading={1.3} style={itemMetaStyle} className={styles.resourceMeta} title={description}>
                  {description}
                </Text>
              )}
              {priorityBadge && (
                <Text as="span" size={10} weight={600} tone="muted" style={badgeStyle} className={styles.resourceBadge} title={priorityBadge}>
                  {priorityBadge}
                </Text>
              )}
              {trailing}
            </span>
          </span>
        </span>
      ) : (
        <>
          <Text as="span" size={13} weight={600} leading={1.35} style={{ ...itemNameStyle, display: 'flex', alignItems: 'center', gap: 6 }}>
            {icon && <Icon name={icon as IconName} size="sm" style={{ flexShrink: 0, color: isActive ? 'var(--lk-accent)' : 'var(--lk-fg-3)' }} />}

            {name || uiText('components.unnamed.54e5aa')}
          </Text>
          {description && <Text as="span" size={11} tone="muted" leading={1.3} style={itemMetaStyle}>{description}</Text>}
        </>
      )}
      {!editorial && (badges?.length || trailing) && (
        <span style={itemBadgeRowStyle}>
          {badges?.map((badge) => (
            <Text as="span" key={badge} size={10} weight={600} tone="muted" style={badgeStyle}>
              {badge}
            </Text>
          ))}
          {trailing}
        </span>
      )}
    </button>
  );
}

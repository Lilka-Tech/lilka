import type { ReactNode } from 'react';
import { useState } from 'react';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import shellStyles from './editorialShells.module.css';
import styles from './ResourceExplorer.module.css';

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
      className={editorial ? `${styles.explorerBase} ${shellStyles.explorer}` : `${styles.explorerBase} ${styles.explorer}`}
      aria-label={ariaLabel ?? `Explorer: ${title}`}
      data-resource-explorer
    >
      <div className={editorial ? `${styles.headerBase} ${shellStyles.explorerHeader}` : `${styles.headerBase} ${styles.header}`}>
        <Text
          as="span"
          size={12}
          weight={700}
          tone="secondary"
          className={editorial ? `${styles.headerTitle} ${shellStyles.explorerTitle}` : styles.headerTitle}
        >
          {icon && <Icon name={icon as IconName} size="sm" />}
          {title}
          {count !== undefined && (
            <Text as="span" size={10} weight={600} tone="muted" className={editorial ? `${styles.countBadge} ${shellStyles.explorerCount}` : styles.countBadge}>
              {count}
            </Text>
          )}
        </Text>
        <Inline gap={4} align="center">
          {headerActions}
          {onCreateClick && (
            <Button variant="ghost" size="sm" iconOnly onClick={onCreateClick} aria-label={createLabel} className={styles.createButton}>
              <Icon name="Plus" size="sm" />
            </Button>
          )}
        </Inline>
      </div>

      {controls && <div className={editorial ? shellStyles.explorerControls : undefined}>{controls}</div>}

      {showSearch && (
        <div className={editorial ? `${styles.searchWrapBase} ${shellStyles.searchWrap}` : `${styles.searchWrapBase} ${styles.searchWrap}`}>
          <div className={styles.searchField}>
            <span className={styles.searchIcon}>
              <Icon name="Search" size="sm" />
            </span>
            <input
              type="text"
              placeholder={searchPlaceholder}
              value={search}
              onChange={(e) => handleSearchChange(e.target.value)}
              className={editorial ? `${styles.searchInputBase} ${shellStyles.searchInput}` : `${styles.searchInputBase} ${styles.searchInput}`}
              aria-label={searchPlaceholder}
            />
          </div>
        </div>
      )}

      <div
        className={editorial ? `${styles.listBase} ${shellStyles.explorerList}` : `${styles.listBase} ${styles.list}`}
        role="group"
        aria-label={uiText('components.list.90850f', { value0: title })}
      >
        {children}
      </div>
    </aside>
  );
}

// --- Resource List Item ---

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
      className={`${styles.itemBase} ${editorial ? `${shellStyles.resourceItem} ${isActive ? shellStyles.resourceItemActive : ''}` : isActive ? styles.itemActive : hovered ? styles.itemHover : ''}`}
    >
      {editorial ? (
        <span className={shellStyles.resourceRow}>
          <span className={shellStyles.resourceGlyph}>{icon ? <Icon name={icon as IconName} size="sm" /> : <Icon name="File" size="sm" />}</span>
          <span className={shellStyles.resourceCopy}>
            <Text as="span" size={13} weight={600} leading={1.35} className={styles.itemName} title={name || uiText('components.unnamed.54e5aa')}>
              {name || uiText('components.unnamed.54e5aa')}
            </Text>
            <span className={shellStyles.resourceMetaRow}>
              {description && (
                <Text as="span" size={11} tone="muted" leading={1.3} className={`${styles.itemMeta} ${shellStyles.resourceMeta}`} title={description}>
                  {description}
                </Text>
              )}
              {priorityBadge && (
                <Text as="span" size={10} weight={600} tone="muted" className={`${styles.badge} ${shellStyles.resourceBadge}`} title={priorityBadge}>
                  {priorityBadge}
                </Text>
              )}
              {trailing}
            </span>
          </span>
        </span>
      ) : (
        <>
          <Text as="span" size={13} weight={600} leading={1.35} className={`${styles.itemName} ${styles.itemNameButton}`}>
            {icon && <Icon name={icon as IconName} size="sm" className={styles.itemIcon} style={{ color: isActive ? 'var(--lk-accent)' : 'var(--lk-fg-3)' }} />}

            {name || uiText('components.unnamed.54e5aa')}
          </Text>
          {description && (
            <Text as="span" size={11} tone="muted" leading={1.3} className={styles.itemMeta}>
              {description}
            </Text>
          )}
        </>
      )}
      {!editorial && (badges?.length || trailing) && (
        <span className={styles.itemBadgeRow}>
          {badges?.map((badge) => (
            <Text as="span" key={badge} size={10} weight={600} tone="muted" className={styles.badge}>
              {badge}
            </Text>
          ))}
          {trailing}
        </span>
      )}
    </button>
  );
}

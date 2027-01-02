import { type ReactNode, useId } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './ContextNav.module.css';
import shellStyles from './editorialShells.module.css';

// --- Types ---

export interface ContextNavItem {
  id: string;
  label: string;
  icon: string;
  count?: number;
  showZeroCount?: boolean;
  status?: 'running' | 'unread';
}

export interface ContextNavGroup {
  id: string;
  label: string;
  items: ContextNavItem[];
}

export interface ContextNavProps {
  items?: ContextNavItem[];
  /** When provided, items render under category headers. Takes precedence over `items`. */
  groups?: ContextNavGroup[];
  footerItems?: ContextNavItem[];
  activeId: string;
  onSelect: (id: string) => void;
  ariaLabel?: string;
  /** Optional content to render below the nav items (e.g. quick actions). */
  footer?: ReactNode;
  variant?: 'default' | 'editorial' | 'explorer';
}

// --- Component ---

function itemClassName(variant: ContextNavProps['variant'], active: boolean): string {
  if (variant === 'explorer') return `${styles.itemBase} ${styles.explorerItem}${active ? ` ${styles.explorerItemActive}` : ''}`;
  if (variant === 'editorial') return `${styles.itemBase} ${shellStyles.contextItem}${active ? ` ${shellStyles.contextItemActive}` : ''}`;
  return `${styles.itemBase} ${styles.item}${active ? ` ${styles.itemActive}` : ''}`;
}

function navClassName(variant: ContextNavProps['variant']): string {
  if (variant === 'explorer') return `${styles.navBase} ${styles.explorerNav}`;
  if (variant === 'editorial') return `${styles.navBase} ${shellStyles.contextNav}`;
  return `${styles.navBase} ${styles.nav}`;
}

export function ContextNav({
  items = [],
  groups,
  footerItems = [],
  activeId,
  onSelect,
  ariaLabel = uiText('components.context.navigation.aec058'),
  footer,
  variant = 'default',
}: ContextNavProps) {
  const editorial = variant === 'editorial';
  const explorer = variant === 'explorer';
  const navId = useId();

  const renderItem = (item: ContextNavItem) => {
    const isActive = activeId === item.id;
    const showCount = item.count !== undefined && (item.count > 0 || item.showZeroCount === true);
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => onSelect(item.id)}
        className={itemClassName(variant, isActive)}
        aria-current={isActive ? 'page' : undefined}
        aria-label={item.label}
        title={item.label}
      >
        <Icon name={item.icon as IconName} size="sm" style={{ color: isActive ? 'var(--lk-accent-ink)' : 'var(--lk-fg-3)' }} />
        {explorer ? (
          <span className={styles.explorerLabel} data-label>
            {item.label}
          </span>
        ) : null}
        {showCount && (
          <span
            className={
              editorial
                ? `${styles.count} ${shellStyles.contextCount}`
                : explorer
                  ? `${styles.count} ${styles.explorerCount}${isActive ? ` ${styles.explorerCountActive}` : ''}`
                  : styles.count
            }
            data-count
          >
            {item.count}
          </span>
        )}
        {item.status === 'running' && (
          <span role="img" aria-label={uiText('components.in.progress.5ca373')} title={uiText('components.in.progress.5ca373')} className={styles.running}>
            <Icon name="Refresh" size="sm" className={styles.spinIcon} />
          </span>
        )}
        {item.status === 'unread' && (
          <span role="img" aria-label={uiText('components.unseen.update.d89fdc')} title={uiText('components.unseen.update.d89fdc')} className={styles.unread} />
        )}
      </button>
    );
  };

  return (
    <nav className={navClassName(variant)} aria-label={ariaLabel} data-context-nav>
      {groups
        ? groups.map((group) => {
            const labelId = `${navId}-group-${group.id}`;
            return (
              <div
                key={group.id}
                role="group"
                aria-labelledby={explorer && group.label ? labelId : undefined}
                className={explorer ? styles.explorerGroup : styles.group}
              >
                {explorer && group.label ? (
                  <div id={labelId} className={styles.explorerGroupLabel}>
                    {group.label}
                  </div>
                ) : null}
                {group.items.map(renderItem)}
              </div>
            );
          })
        : items.map(renderItem)}
      {footerItems.length > 0 && <div className={styles.footer}>{footerItems.map(renderItem)}</div>}
      {footer && <div className={styles.footer}>{footer}</div>}
    </nav>
  );
}

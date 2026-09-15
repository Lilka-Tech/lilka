import type { CSSProperties, ReactNode } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './editorialShells.module.css';

// --- Styles ---

const navStyle: CSSProperties = {
  width: 96,
  minWidth: 96,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 4,
  padding: '12px 8px',
  borderRight: '1px solid var(--lk-border)',
  background: 'var(--lk-bg)',
  overflowY: 'auto',
  flexShrink: 0,
};

const itemStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 3,
  padding: '10px 6px',
  borderRadius: 8,
  cursor: 'pointer',
  border: 'none',
  background: 'transparent',
  width: '100%',
  textAlign: 'center',
  fontFamily: 'var(--lk-ff)',
  transition: 'background 0.1s, box-shadow 0.1s',
};

const itemActiveStyle: CSSProperties = {
  background: 'var(--lk-accent-soft)',
  boxShadow: 'inset 0 0 0 1px color-mix(in oklab, var(--lk-accent) 42%, transparent)',
};

const itemLabelStyle: CSSProperties = {
  fontSize: 10,
  fontWeight: 600,
  lineHeight: 1.2,
  color: 'var(--lk-fg-3)',
  whiteSpace: 'normal',
  maxWidth: '100%',
  overflowWrap: 'normal',
};

const itemLabelActiveStyle: CSSProperties = {
  color: 'var(--lk-accent)',
};

const countStyle: CSSProperties = {
  fontSize: 9,
  fontWeight: 600,
  color: 'var(--lk-fg-3)',
  opacity: 0.7,
};

const groupLabelStyle: CSSProperties = {
  width: '100%',
  padding: '10px 2px 4px',
  fontSize: 9,
  fontWeight: 700,
  letterSpacing: '0.07em',
  textTransform: 'uppercase',
  color: 'var(--lk-fg-2)',
  opacity: 0.9,
  textAlign: 'center',
  lineHeight: 1.2,
};

const groupStyle: CSSProperties = {
  width: '100%',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 4,
};

const groupDividerStyle: CSSProperties = {
  marginTop: 10,
  paddingTop: 6,
  borderTop: '1px solid var(--lk-border)',
};

// --- Types ---

export interface ContextNavItem {
  id: string;
  label: string;
  icon: string;
  count?: number;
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
  variant?: 'default' | 'editorial';
}

// --- Component ---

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

  const renderItem = (item: ContextNavItem) => {
    const isActive = activeId === item.id;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => onSelect(item.id)}
        style={
          editorial ? { ...itemStyle, background: undefined, border: undefined, boxShadow: undefined } : { ...itemStyle, ...(isActive ? itemActiveStyle : {}) }
        }
        className={editorial ? `${styles.contextItem} ${isActive ? styles.contextItemActive : ''}` : undefined}
        aria-current={isActive ? 'page' : undefined}
        title={item.label}
      >
        <Icon name={item.icon as IconName} size="sm" style={{ color: isActive ? 'var(--lk-accent)' : 'var(--lk-fg-3)' }} />
        <span style={{ ...itemLabelStyle, ...(isActive ? itemLabelActiveStyle : {}) }} data-label>
          {item.label}
        </span>
        {item.count !== undefined && item.count > 0 && (
          <span style={countStyle} className={editorial ? styles.contextCount : undefined} data-count>
            {item.count}
          </span>
        )}
        {item.status === 'running' && (
          <span
            role="img"
            aria-label={uiText('components.in.progress.5ca373')}
            title={uiText('components.in.progress.5ca373')}
            style={{ display: 'inline-flex', color: 'var(--lk-run)' }}
          >
            <Icon name="Refresh" size="sm" style={{ width: 11, height: 11, animation: 'lk-context-nav-spin 0.9s linear infinite' }} />
          </span>
        )}
        {item.status === 'unread' && (
          <span
            role="img"
            aria-label={uiText('components.unseen.update.d89fdc')}
            title={uiText('components.unseen.update.d89fdc')}
            style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--lk-info)', flexShrink: 0 }}
          />
        )}
      </button>
    );
  };

  return (
    <nav
      style={editorial ? { ...navStyle, width: undefined, minWidth: undefined, padding: undefined, background: undefined } : navStyle}
      className={editorial ? styles.contextNav : undefined}
      aria-label={ariaLabel}
      data-context-nav
    >
      {groups
        ? groups.map((group, index) => (
            <div key={group.id} style={index === 0 ? groupStyle : { ...groupStyle, ...groupDividerStyle }}>
              <span style={groupLabelStyle} data-group-label>
                {group.label}
              </span>
              {group.items.map(renderItem)}
            </div>
          ))
        : items.map(renderItem)}
      {footerItems.length > 0 && <div style={{ marginTop: 'auto', width: '100%' }}>{footerItems.map(renderItem)}</div>}
      {footer && <div style={{ marginTop: 'auto', width: '100%' }}>{footer}</div>}
    </nav>
  );
}

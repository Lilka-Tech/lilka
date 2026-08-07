import type { CSSProperties, ReactNode } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';

// --- Styles ---

const navStyle: CSSProperties = {
  width: 72,
  minWidth: 72,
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
  border: '1px solid transparent',
  background: 'transparent',
  width: '100%',
  textAlign: 'center',
  fontFamily: 'var(--lk-ff)',
  transition: 'background 0.1s, border-color 0.1s',
};

const itemActiveStyle: CSSProperties = {
  background: 'var(--lk-accent-soft)',
  borderColor: 'color-mix(in oklab, var(--lk-accent) 42%, transparent)',
};

const itemLabelStyle: CSSProperties = {
  fontSize: 10,
  fontWeight: 600,
  lineHeight: 1.2,
  color: 'var(--lk-fg-3)',
  whiteSpace: 'nowrap',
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

// --- Types ---

export interface ContextNavItem {
  id: string;
  label: string;
  icon: string;
  count?: number;
}

export interface ContextNavProps {
  items: ContextNavItem[];
  activeId: string;
  onSelect: (id: string) => void;
  ariaLabel?: string;
  /** Optional content to render below the nav items (e.g. quick actions). */
  footer?: ReactNode;
}

// --- Component ---

export function ContextNav({ items, activeId, onSelect, ariaLabel = 'Navegação contextual', footer }: ContextNavProps) {
  return (
    <nav style={navStyle} aria-label={ariaLabel} data-context-nav>
      {items.map((item) => {
        const isActive = activeId === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelect(item.id)}
            style={{ ...itemStyle, ...(isActive ? itemActiveStyle : {}) }}
            aria-current={isActive ? 'page' : undefined}
            title={item.label}
          >
            <Icon name={item.icon as IconName} size="sm" style={{ color: isActive ? 'var(--lk-accent)' : 'var(--lk-fg-3)' }} />
            <span style={{ ...itemLabelStyle, ...(isActive ? itemLabelActiveStyle : {}) }} data-label>
              {item.label}
            </span>
            {item.count !== undefined && item.count > 0 && (
              <span style={countStyle} data-count>
                {item.count}
              </span>
            )}
          </button>
        );
      })}
      {footer}
    </nav>
  );
}

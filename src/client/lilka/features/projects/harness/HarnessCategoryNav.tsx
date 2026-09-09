import type { CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './HarnessEditorial.module.css';
import { HARNESS_CATEGORIES, type HarnessCategory } from './harness.types';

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
  border: '1px solid transparent',
  background: 'transparent',
  width: '100%',
  textAlign: 'center',
  fontFamily: 'var(--lk-ff)',
  transition: 'background 0.1s, border-color 0.1s',
};

const _itemActiveStyle: CSSProperties = {
  background: 'var(--lk-accent-soft)',
  borderColor: 'color-mix(in oklab, var(--lk-accent) 42%, transparent)',
};

const itemLabelStyle: CSSProperties = {
  fontSize: 10,
  fontWeight: 600,
  lineHeight: 1.2,
  color: 'var(--lk-fg-3)',
  whiteSpace: 'normal',
  maxWidth: '100%',
  overflowWrap: 'anywhere',
};

const itemLabelActiveStyle: CSSProperties = {
  color: 'var(--lk-accent)',
};

interface HarnessCategoryNavProps {
  activeCategory: HarnessCategory;
  onCategoryChange: (category: HarnessCategory) => void;
}

export function HarnessCategoryNav({ activeCategory, onCategoryChange }: HarnessCategoryNavProps) {
  return (
    <nav
      style={{ ...navStyle, background: undefined }}
      className={styles.categoryNav}
      aria-label={uiText('components.harness.categories.8a6222')}
      data-harness-category-nav
    >
      {HARNESS_CATEGORIES.map((category) => {
        const isActive = activeCategory === category.id;
        return (
          <button
            key={category.id}
            type="button"
            onClick={() => onCategoryChange(category.id)}
            style={{ ...itemStyle, background: undefined, border: undefined, boxShadow: undefined }}
            className={`${styles.categoryItem} ${isActive ? styles.categoryItemActive : ''}`}
            aria-current={isActive ? 'page' : undefined}
            title={category.label}
          >
            <Icon name={category.icon as IconName} size="sm" style={{ color: isActive ? 'var(--lk-accent)' : 'var(--lk-fg-3)' }} />
            <span style={{ ...itemLabelStyle, ...(isActive ? itemLabelActiveStyle : {}) }} data-label>
              {category.label}
            </span>
          </button>
        );
      })}
    </nav>
  );
}

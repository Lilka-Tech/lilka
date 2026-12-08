import type { MouseEvent, ReactNode } from 'react';
import { rovingFocusOnKeyDown } from '@/client/lilka/hooks/useRovingFocus';
import { cn } from '@/client/lilka/lib/utils';
import styles from './EditorialSurface.module.css';

export function EditorialPanel({
  eyebrow,
  title,
  description,
  badge,
  actions,
  tone = 'default',
  flush = false,
  className,
  children,
}: {
  eyebrow?: string;
  title?: ReactNode;
  description?: ReactNode;
  badge?: ReactNode;
  actions?: ReactNode;
  tone?: 'default' | 'danger';
  flush?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const hasHeader = Boolean(eyebrow || title || description || badge || actions);
  return (
    <section className={cn(styles.panel, tone === 'danger' && styles.panelDanger, className)}>
      {hasHeader ? (
        <header className={styles.panelHeader}>
          <div className={styles.panelHeaderText}>
            {eyebrow ? <span className={styles.eyebrow}>{eyebrow}</span> : null}
            {title || badge ? (
              <div className={styles.panelTitleRow}>
                {title ? <h3 className={styles.panelTitle}>{title}</h3> : null}
                {badge}
              </div>
            ) : null}
            {description ? <p className={styles.panelDescription}>{description}</p> : null}
          </div>
          {actions ? <div className={styles.panelActions}>{actions}</div> : null}
        </header>
      ) : null}
      <div className={flush ? styles.panelBodyFlush : styles.panelBody}>{children}</div>
    </section>
  );
}

export interface EditorialMetricItem {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: 'default' | 'accent' | 'ok' | 'warn';
}

export function EditorialMetricStrip({ items, className }: { items: EditorialMetricItem[]; className?: string }) {
  return (
    <div className={cn(styles.metricStrip, className)}>
      {items.map((item) => (
        <div key={item.label} className={styles.metricCell}>
          <span className={styles.metricLabel}>{item.label}</span>
          <span
            className={cn(
              styles.metricValue,
              item.tone === 'accent' && styles.metricValueAccent,
              item.tone === 'ok' && styles.metricValueOk,
              item.tone === 'warn' && styles.metricValueWarn,
            )}
          >
            {item.value}
          </span>
          {item.hint ? <span className={styles.metricHint}>{item.hint}</span> : null}
        </div>
      ))}
    </div>
  );
}

export interface EditorialTabItem<T extends string> {
  id: T;
  label: string;
  icon?: ReactNode;
  count?: number | string;
}

export function EditorialTabs<T extends string>({
  items,
  activeId,
  onChange,
  ariaLabel,
  className,
}: {
  items: EditorialTabItem<T>[];
  activeId: T;
  onChange: (id: T) => void;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(styles.tabsBar, className)}
      onKeyDown={(event) => rovingFocusOnKeyDown(event, { horizontal: true })}
    >
      {items.map((item) => {
        const active = item.id === activeId;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            className={cn(styles.tabButton, active && styles.tabButtonActive)}
            onClick={() => onChange(item.id)}
          >
            {item.icon}
            <span>{item.label}</span>
            {item.count !== undefined ? <span className={styles.tabCount}>{item.count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

export function EditorialBadge({
  tone = 'neutral',
  mono = false,
  className,
  children,
}: {
  tone?: 'neutral' | 'accent' | 'ok' | 'warn' | 'err';
  mono?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        styles.badge,
        mono && styles.badgeMono,
        tone === 'accent' && styles.badgeAccent,
        tone === 'ok' && styles.badgeOk,
        tone === 'warn' && styles.badgeWarn,
        tone === 'err' && styles.badgeErr,
        className,
      )}
    >
      {children}
    </span>
  );
}

export function EditorialScopeBar({
  title,
  path,
  badges,
  options,
  selectedValue,
  onSelectValue,
  selectAriaLabel,
  actions,
}: {
  title: string;
  path?: string | null;
  badges?: Array<{ label: string; tone?: 'neutral' | 'accent' | 'ok' | 'warn' | 'err' }>;
  options?: Array<{ value: string; label: string }>;
  selectedValue?: string;
  onSelectValue?: (value: string) => void;
  selectAriaLabel?: string;
  actions?: ReactNode;
}) {
  return (
    <div className={styles.scopeBar}>
      <div className={styles.scopeBarLeft}>
        <div className={styles.scopeBarTop}>
          <span className={styles.scopeBarTitle}>{title}</span>
          {badges?.map((b) => (
            <EditorialBadge key={b.label} tone={b.tone ?? 'neutral'}>
              {b.label}
            </EditorialBadge>
          ))}
          {options && options.length > 1 && onSelectValue ? (
            <select
              aria-label={selectAriaLabel ?? title}
              value={selectedValue ?? ''}
              onChange={(event) => onSelectValue(event.target.value)}
              className={styles.scopeSelect}
            >
              {options.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          ) : null}
        </div>
        {path ? <div className={styles.scopePath}>{path}</div> : null}
      </div>
      {actions ? <div className={styles.scopeBarActions}>{actions}</div> : null}
    </div>
  );
}

export function EditorialListItem({
  active = false,
  title,
  meta,
  right,
  onClick,
  onContextMenu,
  ariaLabel,
}: {
  active?: boolean;
  title: ReactNode;
  meta?: ReactNode;
  right?: ReactNode;
  onClick?: () => void;
  onContextMenu?: (event: MouseEvent<HTMLButtonElement>) => void;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      onContextMenu={onContextMenu}
      aria-pressed={active}
      aria-label={ariaLabel}
      className={cn(styles.listItemButton, active && styles.listItemButtonActive)}
    >
      <div className={styles.listItemTop}>
        <span className={styles.listItemTitle}>{title}</span>
        {right}
      </div>
      {meta ? <span className={styles.listItemMeta}>{meta}</span> : null}
    </button>
  );
}

export { styles as editorialStyles };

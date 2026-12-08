import { type KeyboardEvent, type ReactNode, useId, useRef } from 'react';
import { Chip, Icon, type IconName } from '@/client/lilka/components/atoms';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './TopBar.module.css';

export type { IconName } from '@/client/lilka/components/atoms';

export interface TopBarTabDef {
  id: string;
  label: string;
  icon?: IconName;
  count?: number;
  panelId?: string;
}

export interface TopBarProps {
  title?: ReactNode;
  icon?: IconName;
  subtitle?: ReactNode;
  afterTitle?: ReactNode;
  tabs?: TopBarTabDef[];
  activeTab?: string;
  onTabChange?: (id: string) => void;
  right?: ReactNode;
  ariaLabel?: string;
}

export interface TopBarTitleProps {
  icon: IconName;
  title: string;
  subtitle?: ReactNode;
  after?: ReactNode;
}

export function TopBarTitle({ icon, title, subtitle, after }: TopBarTitleProps) {
  return (
    <Inline gap={10} align="center" className={styles.titleRoot}>
      <Icon name={icon} size="md" />
      <div className={styles.titleBody}>
        <Inline gap={8} align="center" wrap className={styles.titleRow}>
          <Text as="div" size={14} weight={600} className={styles.titleText}>
            {title}
          </Text>
          {after ? <div className={styles.titleAfter}>{after}</div> : null}
        </Inline>
        {subtitle ? (
          <Text as="div" size={12} tone="muted" leading={1.45} className={styles.subtitle}>
            {subtitle}
          </Text>
        ) : null}
      </div>
    </Inline>
  );
}

/**
 * TopBar — app top bar with title, tabs, and right slot.
 * It keeps a compact 40px header when content fits and grows instead of
 * overlapping when actions wrap.
 */
export function TopBar({ title, icon, subtitle, afterTitle, tabs, activeTab, onTabChange, right, ariaLabel }: TopBarProps) {
  const idBase = useId();
  const tabListRef = useRef<HTMLDivElement>(null);
  const titleContent = icon && typeof title === 'string' ? <TopBarTitle icon={icon} title={title} subtitle={subtitle} after={afterTitle} /> : title;
  const activeTabIndex = tabs?.findIndex((tab) => tab.id === activeTab) ?? -1;

  const focusTab = (index: number) => {
    const tab = tabs?.[index];
    if (!tab) return;
    onTabChange?.(tab.id);
    requestAnimationFrame(() => {
      tabListRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[index]?.focus();
    });
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (!tabs || tabs.length === 0) return;
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft' && event.key !== 'Home' && event.key !== 'End') return;

    event.preventDefault();
    if (event.key === 'Home') {
      focusTab(0);
      return;
    }
    if (event.key === 'End') {
      focusTab(tabs.length - 1);
      return;
    }

    const nextIndex = event.key === 'ArrowRight' ? (index + 1) % tabs.length : (index - 1 + tabs.length) % tabs.length;
    focusTab(nextIndex);
  };

  return (
    <Stack as="section" className={`lk-topbar ${styles.topBar}`} aria-label={ariaLabel}>
      {(title || right) && (
        <div className={styles.header} style={{ borderBottom: tabs && tabs.length > 0 ? 'none' : '1px solid var(--lk-border)' }}>
          {title ? <div className={styles.titleSlot}>{titleContent}</div> : <div className={styles.titlePlaceholder} />}
          {right ? (
            <Inline gap={8} align="center" justify="end" wrap className={styles.rightSlot}>
              {right}
            </Inline>
          ) : null}
        </div>
      )}
      {tabs && tabs.length > 0 && (
        <div
          ref={tabListRef}
          role="tablist"
          aria-orientation="horizontal"
          aria-label={ariaLabel ? uiText('components.tabs.044cc5', { value0: ariaLabel }) : uiText('components.tabs.3cc23b')}
          className={styles.tabList}
        >
          {tabs.map((t, i) => {
            const active = activeTab === t.id;
            const tabId = `${idBase}-${t.id}`;
            return (
              <button
                type="button"
                key={t.id}
                id={tabId}
                role="tab"
                aria-selected={active}
                aria-controls={t.panelId}
                tabIndex={active || (activeTabIndex === -1 && i === 0) ? 0 : -1}
                onClick={() => onTabChange?.(t.id)}
                onKeyDown={(event) => handleTabKeyDown(event, i)}
                className={styles.tab}
                style={{
                  borderBottom: active ? '2px solid var(--lk-accent)' : '2px solid transparent',
                  color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
                  fontWeight: active ? 600 : 500,
                }}
              >
                {t.icon && <Icon name={t.icon} size="sm" aria-hidden="true" />}
                <span className={styles.tabLabel}>{t.label}</span>
                {t.count != null && <Chip className={styles.tabCount}>{t.count}</Chip>}
              </button>
            );
          })}
        </div>
      )}
    </Stack>
  );
}

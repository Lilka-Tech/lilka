import type { KeyboardEvent } from 'react';
import { Icon, type IconName } from '@/client/lilka/components/atoms/Icon';
import { UI_LOCALE, t as uiText } from '@/client/lilka/i18n';
import styles from './SidebarViewToggle.module.css';

export type SidebarView = 'conversations' | 'projects' | 'agencies' | 'agents';

export interface SidebarViewToggleProps {
  view: SidebarView;
  onChange: (view: SidebarView) => void;
  counts?: Partial<Record<SidebarView, number>>;
}

const TABS: { id: SidebarView; label: string; icon: IconName }[] = [
  { id: 'conversations', label: uiText('common.chats'), icon: 'Chat' },
  { id: 'projects', label: uiText('components.projects.2ae76d'), icon: 'Folder' },
  { id: 'agents', label: uiText('components.agents.9930c6'), icon: 'Agents' },
  { id: 'agencies', label: uiText('components.agencies.24a882'), icon: 'Agency' },
];

const COUNT_FORMATTER = new Intl.NumberFormat(UI_LOCALE);
const COMPACT_COUNT_FORMATTER = new Intl.NumberFormat(UI_LOCALE, {
  notation: 'compact',
  maximumFractionDigits: 1,
});

function normalizeCount(count: number | undefined): number | null {
  if (typeof count !== 'number' || !Number.isFinite(count)) return null;
  return Math.max(0, Math.floor(count));
}

function formatCount(count: number): string {
  if (count < 1000) return COUNT_FORMATTER.format(count);
  return COMPACT_COUNT_FORMATTER.format(count);
}

export function SidebarViewToggle({ view, onChange, counts }: SidebarViewToggleProps) {
  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const lastIndex = TABS.length - 1;
    let nextIndex: number | null = null;

    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowRight':
        nextIndex = index === lastIndex ? 0 : index + 1;
        break;
      case 'ArrowUp':
      case 'ArrowLeft':
        nextIndex = index === 0 ? lastIndex : index - 1;
        break;
      case 'Home':
        nextIndex = 0;
        break;
      case 'End':
        nextIndex = lastIndex;
        break;
    }

    if (nextIndex === null) return;

    event.preventDefault();
    onChange(TABS[nextIndex].id);
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIndex]?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label={uiText('components.toggle.sidebar.view.dc2108')}
      aria-orientation="vertical"
      className={styles.tabList}
    >
      {TABS.map((tab, index) => {
        const active = view === tab.id;
        const count = normalizeCount(counts?.[tab.id]);
        const countLabel = count === null ? null : COUNT_FORMATTER.format(count);
        const compactCountLabel = count === null ? null : formatCount(count);
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            aria-label={countLabel === null ? tab.label : uiText('components.items.cd0f2e', { value0: tab.label, value1: countLabel ?? '' })}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(tab.id)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            className={styles.tab}
            style={{
              background: active ? 'var(--lk-bg)' : 'transparent',
              color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
              fontWeight: active ? 600 : 500,
              boxShadow: active ? 'var(--lk-sh-1)' : 'none',
            }}
          >
            <Icon aria-hidden="true" name={tab.icon} size="sm" />
            <span className={styles.tabLabel}>{tab.label}</span>
            {count !== null && compactCountLabel !== null && (
              <span
                aria-hidden="true"
                title={uiText('components.items.d61d2b', { value0: countLabel ?? '' })}
                className={styles.tabCount}
                style={{
                  color: active ? 'var(--lk-accent)' : 'var(--lk-fg-4)',
                  background: active ? 'var(--lk-accent-soft)' : 'var(--lk-bg-2)',
                }}
              >
                {compactCountLabel}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

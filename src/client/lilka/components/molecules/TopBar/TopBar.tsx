import { type KeyboardEvent, type ReactNode, useId, useRef } from 'react';
import { Chip, Icon, type IconName } from '@/client/lilka/components/atoms';
import { t as uiText } from '@/client/lilka/i18n';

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
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
      <Icon name={icon} size="md" />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 16, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', overflowWrap: 'anywhere' }}>
            {title}
          </div>
          {after ? <div style={{ flex: '0 0 auto' }}>{after}</div> : null}
        </div>
        {subtitle ? <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', marginTop: 1, lineHeight: 1.45, overflowWrap: 'anywhere' }}>{subtitle}</div> : null}
      </div>
    </div>
  );
}

/**
 * TopBar — app top bar with title, tabs, and right slot.
 * It keeps the compact 44px height when content fits and grows instead of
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
    <section
      className="lk-topbar"
      aria-label={ariaLabel}
      style={{
        flexShrink: 0,
        display: 'flex',
        flexDirection: 'column',
        minWidth: 0,
        background: 'var(--lk-bg)',
      }}
    >
      {(title || right) && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            padding: '8px 22px',
            minHeight: 52,
            borderBottom: tabs && tabs.length > 0 ? 'none' : '1px solid var(--lk-border)',
            minWidth: 0,
            flexWrap: 'wrap',
          }}
        >
          {title ? <div style={{ flex: '1 1 260px', minWidth: 0 }}>{titleContent}</div> : <div style={{ flex: 1, minWidth: 0 }} />}
          {right ? (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8, flex: '0 1 auto', flexWrap: 'wrap' }}>{right}</div>
          ) : null}
        </div>
      )}
      {tabs && tabs.length > 0 && (
        <div
          ref={tabListRef}
          role="tablist"
          aria-orientation="horizontal"
          aria-label={ariaLabel ? uiText('components.tabs.044cc5', { value0: ariaLabel }) : uiText('components.tabs.3cc23b')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            padding: '0 22px',
            borderBottom: '1px solid var(--lk-border)',
            minWidth: 0,
            overflowX: 'auto',
            overflowY: 'hidden',
            overscrollBehaviorX: 'contain',
            scrollPaddingInline: 22,
          }}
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
                style={{
                  height: 38,
                  minHeight: 38,
                  minWidth: 44,
                  maxWidth: 'min(240px, calc(100vw - 44px))',
                  padding: '0 12px',
                  background: 'transparent',
                  border: 0,
                  borderBottom: active ? '2px solid var(--lk-accent)' : '2px solid transparent',
                  borderRadius: 0,
                  color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
                  fontSize: 12,
                  fontWeight: active ? 600 : 500,
                  fontFamily: 'var(--lk-ff)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                  boxShadow: 'none',
                  transition: 'color 100ms ease, border-color 100ms ease',
                }}
              >
                {t.icon && <Icon name={t.icon} size="sm" aria-hidden="true" />}
                <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.label}</span>
                {t.count != null && <Chip style={{ height: 16, fontSize: 10 }}>{t.count}</Chip>}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

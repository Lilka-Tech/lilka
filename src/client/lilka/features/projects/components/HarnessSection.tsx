import { type CSSProperties, type KeyboardEvent, type ReactNode, useId, useRef } from 'react';
import { Chip, Icon, type IconName } from '@/client/lilka/components/atoms';
import type { TopBarTabDef } from '@/client/lilka/components/molecules/TopBar';
import { t as uiText } from '@/client/lilka/i18n';
import {
  HARNESS_PANEL_MIN_HEIGHT,
  harnessPanelBodyStyle,
  harnessSectionActionsStyle,
  harnessSectionBodyStyle,
  harnessSectionCardStyle,
  harnessSectionDescStyle,
  harnessSectionHeaderStyle,
  harnessSectionTabsStyle,
  harnessSectionTitleRowStyle,
  harnessSectionTitleStyle,
} from '../harnessUiShared';

export interface HarnessSectionProps {
  id?: string;
  title: string;
  description?: ReactNode;
  icon?: IconName;
  actions?: ReactNode;
  tabs?: TopBarTabDef[];
  activeTab?: string;
  onTabChange?: (id: string) => void;
  variant?: 'default' | 'panel';
  minHeight?: number;
  children: ReactNode;
  'aria-label'?: string;
}

export function HarnessSection({
  id,
  title,
  description,
  icon,
  actions,
  tabs,
  activeTab,
  onTabChange,
  variant = 'default',
  minHeight = HARNESS_PANEL_MIN_HEIGHT,
  children,
  'aria-label': ariaLabel,
}: HarnessSectionProps) {
  const idBase = useId();
  const tabListRef = useRef<HTMLDivElement>(null);
  const activeTabIndex = tabs?.findIndex((tab) => tab.id === activeTab) ?? -1;
  const hasTabs = Boolean(tabs && tabs.length > 0);

  const bodyStyle: CSSProperties = variant === 'panel' ? harnessPanelBodyStyle(minHeight) : harnessSectionBodyStyle;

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
    <section id={id} style={harnessSectionCardStyle} aria-label={ariaLabel ?? title}>
      <div style={{ ...harnessSectionHeaderStyle, paddingBottom: hasTabs ? 10 : 14 }}>
        <div style={harnessSectionTitleRowStyle}>
          {icon ? <Icon name={icon} size="md" style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" /> : null}
          <div style={{ minWidth: 0 }}>
            <h2 style={harnessSectionTitleStyle}>{title}</h2>
            {description ? <p style={harnessSectionDescStyle}>{description}</p> : null}
          </div>
        </div>
        {actions ? <div style={harnessSectionActionsStyle}>{actions}</div> : null}
      </div>

      {hasTabs ? (
        <div
          ref={tabListRef}
          role="tablist"
          aria-orientation="horizontal"
          aria-label={uiText('projects.tabs.044cc5', { value0: title })}
          style={harnessSectionTabsStyle}
        >
          {tabs?.map((tab, index) => {
            const active = activeTab === tab.id;
            const tabId = `${idBase}-${tab.id}`;
            return (
              <button
                type="button"
                key={tab.id}
                id={tabId}
                role="tab"
                aria-selected={active}
                aria-controls={tab.panelId}
                tabIndex={active || (activeTabIndex === -1 && index === 0) ? 0 : -1}
                onClick={() => onTabChange?.(tab.id)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
                style={{
                  height: 36,
                  minHeight: 36,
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
                }}
              >
                {tab.icon ? <Icon name={tab.icon} size="sm" aria-hidden="true" /> : null}
                <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tab.label}</span>
                {tab.count != null ? <Chip style={{ height: 16, fontSize: 10 }}>{tab.count}</Chip> : null}
              </button>
            );
          })}
        </div>
      ) : null}

      <div style={bodyStyle}>{children}</div>
    </section>
  );
}

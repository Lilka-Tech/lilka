import type { ReactNode } from 'react';
import { Chip, Icon, type IconName } from '@/client/lilka/components/atoms';

export type { IconName } from '@/client/lilka/components/atoms';

export interface TopBarTabDef {
  id: string;
  label: string;
  icon?: IconName;
  count?: number;
}

export interface TopBarProps {
  title?: ReactNode;
  tabs?: TopBarTabDef[];
  activeTab?: string;
  onTabChange?: (id: string) => void;
  right?: ReactNode;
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
          <div style={{ fontSize: 16, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</div>
          {after}
        </div>
        {subtitle ? <div style={{ fontSize: 12, color: 'var(--lk-fg-3)', marginTop: 1, lineHeight: 1.35 }}>{subtitle}</div> : null}
      </div>
    </div>
  );
}

/**
 * TopBar — app top bar with title, tabs, and right slot.
 * It keeps the compact 44px height when content fits and grows instead of
 * overlapping when actions wrap.
 */
export function TopBar({ title, tabs, activeTab, onTabChange, right }: TopBarProps) {
  return (
    <div
      className="lk-topbar"
      style={{
        flexShrink: 0,
        display: 'flex',
        flexDirection: 'column',
        minWidth: 0,
        background: 'var(--lk-bg)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          padding: '18px 22px 14px',
          borderBottom: '1px solid var(--lk-border)',
          minWidth: 0,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ flex: '1 1 260px', minWidth: 0 }}>{title}</div>
        {right ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8, flex: '0 1 auto', flexWrap: 'wrap' }}>{right}</div>
        ) : null}
      </div>
      {tabs && tabs.length > 0 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            padding: '12px 22px 0',
            borderBottom: '1px solid var(--lk-border)',
            minWidth: 0,
            overflowX: 'auto',
            overflowY: 'hidden',
          }}
        >
          {tabs.map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                type="button"
                key={t.id}
                onClick={() => onTabChange?.(t.id)}
                style={{
                  height: 32,
                  padding: '0 10px',
                  background: active ? 'var(--lk-panel)' : 'transparent',
                  border: 0,
                  borderRadius: 8,
                  color: active ? 'var(--lk-accent)' : 'var(--lk-fg-3)',
                  fontSize: 12.5,
                  fontWeight: active ? 600 : 500,
                  fontFamily: 'var(--lk-ff)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  marginBottom: 10,
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                  boxShadow: active ? 'var(--lk-sh-1)' : 'none',
                }}
              >
                {t.icon && <Icon name={t.icon} size="sm" aria-hidden="true" />}
                {t.label}
                {t.count != null && <Chip style={{ height: 16, fontSize: 10 }}>{t.count}</Chip>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

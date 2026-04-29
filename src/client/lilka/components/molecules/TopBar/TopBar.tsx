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

/**
 * TopBar — 44px-tall app top bar with title, tabs, and right slot.
 * Mirrors mock `TopBar` (shell.jsx:97-133).
 */
export function TopBar({ title, tabs, activeTab, onTabChange, right }: TopBarProps) {
  return (
    <div
      style={{
        height: 44,
        flexShrink: 0,
        display: 'flex',
        alignItems: 'stretch',
        borderBottom: '1px solid var(--lk-border)',
        background: 'var(--lk-bg)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: '0 16px',
          minWidth: 0,
          flex: '0 1 auto',
          overflow: 'hidden',
        }}
      >
        {title}
      </div>
      {tabs && tabs.length > 0 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-end',
            gap: 0,
            paddingLeft: 8,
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
                  height: '100%',
                  padding: '0 14px',
                  background: 'transparent',
                  border: 0,
                  borderBottom: `2px solid ${active ? 'var(--lk-fg)' : 'transparent'}`,
                  color: active ? 'var(--lk-fg)' : 'var(--lk-fg-3)',
                  fontSize: 12.5,
                  fontWeight: active ? 600 : 500,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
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
      <div style={{ flex: 1, minWidth: 12 }} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '0 12px', flexShrink: 0 }}>{right}</div>
    </div>
  );
}

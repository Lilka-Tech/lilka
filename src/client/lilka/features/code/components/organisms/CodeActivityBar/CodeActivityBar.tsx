import type { CSSProperties } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import type { IconName } from '@/client/lilka/components/atoms/Icon/iconMap';
import { OPEN_SETTINGS_EVENT } from '@/client/lilka/layouts/ConsoleSidebar/ConsoleSidebar.helpers';

export type CodeActivityPanel = 'files' | 'search' | 'git' | 'ai';

interface ActivityItem {
  id: CodeActivityPanel | 'settings';
  icon: IconName;
  label: string;
  badge?: number;
  accent?: boolean;
}

const ITEMS: readonly ActivityItem[] = [
  { id: 'files', icon: 'Folder', label: 'Files' },
  { id: 'search', icon: 'Search', label: 'Search' },
  { id: 'git', icon: 'Git', label: 'Source control', badge: 3 },
  { id: 'ai', icon: 'Sparkles', label: 'AI', accent: true },
  { id: 'settings', icon: 'Settings', label: 'Settings' },
];

const railStyle: CSSProperties = {
  width: 44,
  flexShrink: 0,
  background: 'var(--lk-bg-2)',
  borderRight: '1px solid var(--lk-border)',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  padding: '8px 0',
  gap: 4,
};

export interface CodeActivityBarProps {
  activePanel: CodeActivityPanel;
  onPanelChange: (panel: CodeActivityPanel) => void;
}

/**
 * CodeActivityBar — vertical 44px rail with Files / Search / Git / AI / Settings.
 * Mirrors mock `code-mode.jsx:37-62`. Settings dispatches the global
 * `lilka:openSettings` event picked up by `SettingsOverlayProvider`.
 */
export function CodeActivityBar({ activePanel, onPanelChange }: CodeActivityBarProps) {
  return (
    <div style={railStyle} role="tablist" aria-label="Code activity bar">
      {ITEMS.map((item) => {
        const active = item.id === activePanel;
        const color = item.accent ? 'var(--lk-accent)' : active ? 'var(--lk-fg)' : 'var(--lk-fg-3)';
        return (
          <button
            key={item.id}
            type="button"
            title={item.label}
            aria-label={item.label}
            aria-pressed={item.id !== 'settings' ? active : undefined}
            onClick={() => {
              if (item.id === 'settings') {
                window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT));
                return;
              }
              onPanelChange(item.id);
            }}
            style={{
              width: 36,
              height: 36,
              borderRadius: 6,
              border: 0,
              background: active ? 'var(--lk-panel)' : 'transparent',
              color,
              cursor: 'pointer',
              display: 'grid',
              placeItems: 'center',
              position: 'relative',
              boxShadow: active ? 'var(--lk-sh-1)' : 'none',
            }}
          >
            <Icon name={item.icon} size="md" />
            {item.badge !== undefined && (
              <span
                style={{
                  position: 'absolute',
                  top: 4,
                  right: 4,
                  minWidth: 14,
                  height: 14,
                  padding: '0 3px',
                  borderRadius: 999,
                  background: 'var(--lk-accent)',
                  color: '#fff',
                  fontSize: 9,
                  fontWeight: 600,
                  display: 'grid',
                  placeItems: 'center',
                }}
              >
                {item.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

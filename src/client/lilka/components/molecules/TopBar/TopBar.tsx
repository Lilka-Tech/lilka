import type { ReactNode } from 'react';

// TODO(FE-A): import the canonical `IconName` union from
// `@/client/lilka/components/atoms` once it lands. Until then we accept any
// string and render an inline placeholder map.
export type IconName = string;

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

// TODO(FE-A): drop this map and use the shared atoms `<Icon name=... />`.
// Paths are copied verbatim from `~/Downloads/lilka design/src/icons.jsx`.
// Stored as a `Map` so the canonical PascalCase `IconName` keys don't trip the
// camelCase naming-convention lint while still being literal-keyed.
const ICON_PATHS = new Map<IconName, string>([
  [
    'Settings',
    'M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1A2 2 0 1 1 4.3 17l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1A2 2 0 1 1 7 4.3l.1.1a1.7 1.7 0 0 0 1.8.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z',
  ],
  ['Prompt', 'M4 5h16v12H8l-4 4V5Z'],
  ['Tool', 'M14.7 6.3a4 4 0 0 1-5.4 5.4l-6 6a1.5 1.5 0 0 0 2.1 2.1l6-6a4 4 0 0 0 5.4-5.4l-2.1 2.1-1.4-1.4 2.1-2.1a4 4 0 0 0-.7-.7Z'],
  ['Play', 'M6 4l14 8-14 8V4Z'],
  ['List', 'M8 6h13M8 12h13M8 18h13M4 6h.01M4 12h.01M4 18h.01'],
]);

function MiniIcon({ name }: { name: IconName }) {
  const d = ICON_PATHS.get(name);
  if (!d) return null;
  // Settings + Play render filled differently in the mock; for tab icons we use
  // outline strokes via the `.lk-i` class so they match adjacent text colour.
  return (
    <svg className="lk-i lk-i-sm" viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} />
    </svg>
  );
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
          flex: '0 0 auto',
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
                {t.icon && <MiniIcon name={t.icon} />}
                {t.label}
                {t.count != null && (
                  <span className="lk-chip" style={{ height: 16, fontSize: 10 }}>
                    {t.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
      <div style={{ flex: 1 }} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '0 12px' }}>{right}</div>
    </div>
  );
}

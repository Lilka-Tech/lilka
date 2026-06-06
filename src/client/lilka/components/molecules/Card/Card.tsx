import type { ReactNode } from 'react';

export interface CardProps {
  title?: ReactNode;
  subtitle?: ReactNode;
  right?: ReactNode;
  pad?: boolean;
  children: ReactNode;
}

/**
 * Card — bordered panel with optional title/subtitle/right header slot.
 * Mirrors mock `Card` (agent-config.jsx:80-95).
 */
export function Card({ title, subtitle, right, pad = true, children }: CardProps) {
  return (
    <div
      style={{
        background: 'var(--lk-panel)',
        border: '1px solid var(--lk-border)',
        borderRadius: 'var(--lk-r-lg)',
        boxShadow: 'var(--lk-sh-1)',
        minWidth: 0,
        overflow: 'hidden',
      }}
    >
      {title && (
        <div
          style={{
            padding: '12px 16px',
            borderBottom: '1px solid var(--lk-divider)',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            minWidth: 0,
          }}
        >
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 600, overflowWrap: 'anywhere', textWrap: 'pretty' }}>{title}</div>
            {subtitle && (
              <div style={{ fontSize: 11.5, color: 'var(--lk-fg-3)', marginTop: 2, lineHeight: 1.45, overflowWrap: 'anywhere', textWrap: 'pretty' }}>
                {subtitle}
              </div>
            )}
          </div>
          {right && <div style={{ flexShrink: 0, minWidth: 0 }}>{right}</div>}
        </div>
      )}
      <div style={{ padding: pad ? 16 : 0, minWidth: 0 }}>{children}</div>
    </div>
  );
}

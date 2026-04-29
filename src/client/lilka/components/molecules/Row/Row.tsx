import type { ReactNode } from 'react';

export interface RowProps {
  label: string;
  children: ReactNode;
}

/**
 * Row — 140px label + flexible content grid row.
 * Mirrors mock `Row` (agent-config.jsx:207-214).
 */
export function Row({ label, children }: RowProps) {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(96px, 140px) minmax(0, 1fr)',
        alignItems: 'center',
        padding: '8px 0',
        gap: 12,
        minWidth: 0,
      }}
    >
      <div style={{ fontSize: 12, color: 'var(--lk-fg-2)', fontWeight: 500 }}>{label}</div>
      <div style={{ minWidth: 0 }}>{children}</div>
    </div>
  );
}

export interface StatProps {
  label: string;
  value: string | number;
}

/**
 * Stat — vertical key/value with muted 10.5px label over bold 13px value.
 * Mirrors mock `Stat` (agent-config.jsx:71-78).
 */
export function Stat({ label, value }: StatProps) {
  return (
    <div style={{ minWidth: 0 }}>
      <div
        style={{
          fontSize: 10.5,
          color: 'var(--lk-fg-3)',
          fontFamily: 'var(--lk-ff)',
        }}
      >
        {label}
      </div>
      <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 160 }}>{value}</div>
    </div>
  );
}

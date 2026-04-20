export interface KvProps {
  k: string;
  v: string | number;
}

/**
 * Kv — horizontal mono key/value row (key dim, value right-aligned).
 * Mirrors mock `Kv` (agent-config.jsx:429-436).
 */
export function Kv({ k, v }: KvProps) {
  return (
    <div
      className="lk-mono"
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        fontSize: 11.5,
      }}
    >
      <span style={{ color: 'var(--lk-fg-4)' }}>{k}</span>
      <span>{v}</span>
    </div>
  );
}

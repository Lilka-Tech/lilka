export interface SliderProps {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  help?: string;
  format?: (v: number) => string | number;
  onChange?: (v: number) => void;
}

/**
 * Slider — labeled slider with mono-formatted value and optional help text.
 * Mirrors mock `Slider` (agent-config.jsx:222-238).
 *
 * Visual implementation with an invisible native `<input type="range">` overlay
 * for keyboard / mouse accessibility. If `onChange` is omitted the input is
 * still focusable but values are not propagated.
 */
export function Slider({ label, value, min = 0, max = 1, step = 0.05, help, format, onChange }: SliderProps) {
  const pct = ((value - min) / (max - min)) * 100;
  const fmt = format ?? ((v: number) => v);
  return (
    <div style={{ padding: '8px 0' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 6,
        }}
      >
        <span style={{ fontSize: 12, fontWeight: 500 }}>{label}</span>
        <span className="lk-mono" style={{ fontSize: 11.5, color: 'var(--lk-fg-2)' }}>
          {fmt(value)}
        </span>
      </div>
      <div
        style={{
          position: 'relative',
          height: 4,
          background: 'var(--lk-bg-3)',
          borderRadius: 999,
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            bottom: 0,
            width: `${pct}%`,
            background: 'var(--lk-accent)',
            borderRadius: 999,
          }}
        />
        <div
          style={{
            position: 'absolute',
            left: `${pct}%`,
            top: '50%',
            transform: 'translate(-50%, -50%)',
            width: 14,
            height: 14,
            borderRadius: 999,
            background: 'var(--lk-panel)',
            border: '1.5px solid var(--lk-accent)',
            boxShadow: 'var(--lk-sh-1)',
            pointerEvents: 'none',
          }}
        />
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange?.(Number(e.target.value))}
          aria-label={label}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            opacity: 0,
            cursor: onChange ? 'pointer' : 'default',
            margin: 0,
          }}
        />
      </div>
      {help && <div style={{ fontSize: 10.5, color: 'var(--lk-fg-3)', marginTop: 4 }}>{help}</div>}
    </div>
  );
}

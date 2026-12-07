import { useId } from 'react';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { t as uiText } from '@/client/lilka/i18n';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';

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
 * still focusable but values are not propagated. The fill/thumb glide is
 * disabled under `prefers-reduced-motion`.
 */
export function Slider({ label, value, min = 0, max = 1, step = 0.05, help, format, onChange }: SliderProps) {
  const reduced = useReducedMotion();
  const generatedId = useId();
  const labelText = label.trim() || uiText('components.slider.9258fd');
  const helpId = help ? `${generatedId}-help` : undefined;
  const range = max - min;
  const safeValue = Number.isFinite(value) ? value : min;
  const boundedValue = Math.min(Math.max(safeValue, Math.min(min, max)), Math.max(min, max));
  const pct = range === 0 ? 0 : Math.min(Math.max(((boundedValue - min) / range) * 100, 0), 100);
  const fmt = format ?? ((v: number) => v);
  return (
    <div style={{ minWidth: 0, padding: '8px 0' }}>
      <Inline
        gap={12}
        align="center"
        justify="between"
        style={{
          marginBottom: 6,
        }}
      >
        <Text as="span" size={12} weight={500} style={{ minWidth: 0, overflowWrap: 'anywhere' }} title={labelText}>
          {labelText}
        </Text>
        <span className="lk-mono" style={{ flexShrink: 0, fontSize: 11.5, color: 'var(--lk-fg-2)' }} title={String(fmt(boundedValue))}>
          {fmt(boundedValue)}
        </span>
      </Inline>
      <Inline
        align="center"
        style={{
          position: 'relative',
          minHeight: 44,
        }}
      >
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            right: 0,
            left: 0,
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
              transition: reduced ? 'none' : 'width .12s var(--ease-out)',
            }}
          />
        </div>
        <div
          aria-hidden="true"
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
            transition: reduced ? 'none' : 'left .12s var(--ease-out)',
          }}
        />
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={boundedValue}
          onChange={(e) => onChange?.(Number(e.target.value))}
          aria-label={labelText}
          aria-describedby={helpId}
          aria-valuetext={String(fmt(boundedValue))}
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
      </Inline>
      {help && (
        <div id={helpId} style={{ overflowWrap: 'anywhere', fontSize: 10.5, color: 'var(--lk-fg-3)', marginTop: 4 }}>
          {help}
        </div>
      )}
    </div>
  );
}

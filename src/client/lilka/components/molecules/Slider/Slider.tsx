import { useId } from 'react';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { t as uiText } from '@/client/lilka/i18n';
import { Inline } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import styles from './Slider.module.css';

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
    <div className={styles.root}>
      <Inline
        gap={12}
        align="center"
        justify="between"
        className={styles.header}
      >
        <Text as="span" size={12} weight={500} className={styles.label} title={labelText}>
          {labelText}
        </Text>
        <span className={`lk-mono ${styles.value}`} title={String(fmt(boundedValue))}>
          {fmt(boundedValue)}
        </span>
      </Inline>
      <Inline
        align="center"
        className={styles.trackArea}
      >
        <div
          aria-hidden="true"
          className={styles.track}
        >
          <div
            className={styles.fill} style={{ width: `${pct}%`, transition: reduced ? 'none' : 'width .12s var(--ease-out)' }}
          />
        </div>
        <div
          aria-hidden="true"
          className={styles.thumb} style={{ left: `${pct}%`, transition: reduced ? 'none' : 'left .12s var(--ease-out)' }}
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
          className={styles.range} style={{ cursor: onChange ? 'pointer' : 'default' }}
        />
      </Inline>
      {help && (
        <div id={helpId} className={styles.help}>
          {help}
        </div>
      )}
    </div>
  );
}

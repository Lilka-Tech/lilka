import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { t as uiText } from '@/client/lilka/i18n';
export interface ToggleProps {
  on: boolean;
  onChange?: (next: boolean) => void;
  disabled?: boolean;
  label?: string;
  helpText?: string;
  ariaLabel?: string;
}

/**
 * Toggle — 44x44 switch target with a 30x18 visual pill and 14x14 thumb.
 * Mirrors mock `Toggle` (agent-config.jsx:338-352).
 *
 * The thumb/track slide is disabled under `prefers-reduced-motion` (transition
 * set to `none`), so state changes are instant without motion. Controlled
 * state, `onChange` and aria are unchanged.
 */
export function Toggle({ on, onChange, disabled, label, helpText, ariaLabel }: ToggleProps) {
  const reduced = useReducedMotion();
  const control = (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={ariaLabel ?? label ?? uiText('components.toggle.option.4a075d')}
      disabled={disabled}
      onClick={() => !disabled && onChange?.(!on)}
      style={{
        width: 44,
        height: 44,
        borderRadius: 999,
        background: 'transparent',
        position: 'relative',
        cursor: disabled ? 'not-allowed' : 'pointer',
        border: 0,
        padding: 0,
        opacity: disabled ? 0.5 : 1,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: 30,
          height: 18,
          borderRadius: 999,
          background: on ? 'var(--lk-accent)' : 'var(--lk-border-strong)',
          position: 'relative',
          transition: reduced ? 'none' : 'background .15s',
        }}
      >
        <span
          style={{
            position: 'absolute',
            top: 2,
            left: on ? 14 : 2,
            width: 14,
            height: 14,
            borderRadius: 999,
            background: '#fff',
            transition: reduced ? 'none' : 'left .15s',
            boxShadow: '0 1px 2px rgba(0,0,0,0.2)',
          }}
        />
      </span>
    </button>
  );

  if (!label && !helpText) return control;

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      {control}
      <span style={{ display: 'grid', gap: 2, minWidth: 0 }}>
        {label ? <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--lk-fg)' }}>{label}</span> : null}
        {helpText ? <span style={{ fontSize: 11, color: 'var(--lk-fg-3)', lineHeight: 1.35 }}>{helpText}</span> : null}
      </span>
    </div>
  );
}

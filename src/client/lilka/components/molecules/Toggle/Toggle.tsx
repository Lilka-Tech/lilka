import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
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
 * Toggle — 32x32 switch target with a 28x16 visual pill and 12x12 thumb.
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
        width: 32,
        height: 32,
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
          width: 28,
          height: 16,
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
            width: 12,
            height: 12,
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
    <Inline gap={6}>
      {control}
      <Stack gap={2} style={{ minWidth: 0 }}>
        {label ? <Text as="span" size={12} weight={600} tone="default">{label}</Text> : null}
        {helpText ? <Text as="span" size={11} tone="muted" leading={1.35}>{helpText}</Text> : null}
      </Stack>
    </Inline>
  );
}

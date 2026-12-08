import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import { Text } from '@/client/lilka/components/ui/text';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { t as uiText } from '@/client/lilka/i18n';
import styles from './Toggle.module.css';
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
      className={styles.control}
      style={{ cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.5 : 1 }}
    >
      <span
        aria-hidden="true"
        className={styles.track}
        style={{ background: on ? 'var(--lk-accent)' : 'var(--lk-border-strong)', transition: reduced ? 'none' : 'background .15s' }}
      >
        <span className={styles.thumb} style={{ left: on ? 14 : 2, transition: reduced ? 'none' : 'left .15s' }} />
      </span>
    </button>
  );

  if (!label && !helpText) return control;

  return (
    <Inline gap={6}>
      {control}
      <Stack gap={2} className={styles.labelStack}>
        {label ? (
          <Text as="span" size={12} weight={600} tone="default">
            {label}
          </Text>
        ) : null}
        {helpText ? (
          <Text as="span" size={11} tone="muted" leading={1.35}>
            {helpText}
          </Text>
        ) : null}
      </Stack>
    </Inline>
  );
}

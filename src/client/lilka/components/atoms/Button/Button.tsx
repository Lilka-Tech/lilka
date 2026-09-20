import { type ButtonHTMLAttributes, type CSSProperties, forwardRef, type ReactNode } from 'react';
import { motionDurations, motionEasings } from '@/client/lilka/components/motion';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { cn } from '@/client/lilka/lib/utils';

export type ButtonVariant = 'default' | 'primary' | 'accent' | 'ghost';
export type ButtonSize = 'md' | 'sm';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  iconOnly?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
}

// Token-driven press micro-interaction: a subtle scale on :active, layered on
// top of the `.lk-btn` transition without overriding its color/border tweens.
// Never uses hard-coded colors; the ease comes from the design-system tokens.
const pressStyle: CSSProperties = {
  transition: `transform ${motionDurations.fast}ms ${motionEasings.spring}`,
};

/**
 * Button — wraps the `.lk-btn` CSS atom defined in `globals.css`.
 * Variants and sizes map 1:1 to the CSS modifier classes (`lk-primary`,
 * `lk-accent`, `lk-ghost`, `lk-sm`, `lk-icon`).
 *
 * A subtle press micro-interaction is layered on internally and is disabled
 * under `prefers-reduced-motion`, preserving the public API (props, variants,
 * callbacks, aria, disabled, focus) unchanged.
 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'default', size = 'md', iconOnly = false, leftIcon, rightIcon, className, children, type, style, ...rest }, ref) => {
    const reduced = useReducedMotion();
    const animate = !reduced;
    return (
      <button
        ref={ref}
        type={type ?? 'button'}
        data-motion={animate ? 'press' : 'static'}
        className={cn(
          'lk-btn',
          variant !== 'default' && `lk-${variant}`,
          size === 'sm' && 'lk-sm',
          iconOnly && 'lk-icon',
          className,
          animate && 'lk-btn-press',
        )}
        style={animate ? { ...pressStyle, ...style } : style}
        {...rest}
      >
        {leftIcon}
        {children}
        {rightIcon}
      </button>
    );
  },
);

Button.displayName = 'Button';

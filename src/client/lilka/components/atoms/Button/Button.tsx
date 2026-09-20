import { type ButtonHTMLAttributes, forwardRef, type ReactNode } from 'react';
import { usePressMotion } from '@/client/lilka/components/motion';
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
    const press = usePressMotion();
    return (
      <button
        ref={ref}
        type={type ?? 'button'}
        data-motion={press['data-motion']}
        className={cn('lk-btn', variant !== 'default' && `lk-${variant}`, size === 'sm' && 'lk-sm', iconOnly && 'lk-icon', className, press.pressClassName)}
        style={press.pressStyle ? { ...press.pressStyle, ...style } : style}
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

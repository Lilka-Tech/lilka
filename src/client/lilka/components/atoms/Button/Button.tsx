import { type ButtonHTMLAttributes, forwardRef, type ReactNode } from 'react';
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
 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'default', size = 'md', iconOnly = false, leftIcon, rightIcon, className, children, type, ...rest }, ref) => {
    return (
      <button
        ref={ref}
        type={type ?? 'button'}
        className={cn('lk-btn', variant !== 'default' && `lk-${variant}`, size === 'sm' && 'lk-sm', iconOnly && 'lk-icon', className)}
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

import type { AnchorHTMLAttributes } from 'react';
import { usePressMotion } from '@/client/lilka/components/motion/usePressMotion';
import { cn } from '@/client/lilka/lib/utils';
import styles from './LinkButton.module.css';

export type LinkButtonVariant = 'default' | 'primary' | 'accent' | 'ghost';
export type LinkButtonSize = 'md' | 'sm';

export interface LinkButtonProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  variant?: LinkButtonVariant;
  size?: LinkButtonSize;
  iconOnly?: boolean;
}

/**
 * Anchor styled as `.lk-btn` with the same press micro-interaction as `Button`.
 */
export function LinkButton({ variant = 'default', size = 'md', iconOnly = false, className, style, children, ...rest }: LinkButtonProps) {
  const press = usePressMotion();
  return (
    <a
      className={cn(
        'lk-btn',
        variant !== 'default' && `lk-${variant}`,
        size === 'sm' && 'lk-sm',
        iconOnly && 'lk-icon',
        press.pressClassName,
        styles.link,
        className,
      )}
      data-motion={press['data-motion']}
      style={{ ...press.pressStyle, ...style }}
      {...rest}
    >
      {children}
    </a>
  );
}

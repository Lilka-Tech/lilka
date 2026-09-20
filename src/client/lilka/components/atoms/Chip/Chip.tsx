import type { HTMLAttributes, ReactNode } from 'react';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { cn } from '@/client/lilka/lib/utils';

export type ChipTone = 'default' | 'accent' | 'ok' | 'run' | 'err' | 'info';

export interface ChipProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: ChipTone;
  leftIcon?: ReactNode;
}

/**
 * Chip — wraps the `.lk-chip` CSS atom from `globals.css`.
 * The default tone has no modifier; all others map to `lk-<tone>`.
 *
 * A subtle hover micro-interaction (`.lk-chip-motion`) is layered on and is
 * disabled under `prefers-reduced-motion`. The public API (props/aria) is
 * unchanged.
 */
export const Chip = ({ tone = 'default', leftIcon, className, children, ...rest }: ChipProps) => {
  const reduced = useReducedMotion();
  return (
    <span
      className={cn('lk-chip', tone !== 'default' && `lk-${tone}`, !reduced && 'lk-chip-motion', className)}
      data-motion={reduced ? 'reduce' : 'full'}
      {...rest}
    >
      {leftIcon}
      {children}
    </span>
  );
};

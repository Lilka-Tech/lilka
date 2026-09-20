import type { HTMLAttributes, ReactNode } from 'react';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { cn } from '@/client/lilka/lib/utils';

export interface KbdProps extends HTMLAttributes<HTMLSpanElement> {
  children: ReactNode;
}

/**
 * Kbd — keyboard hint pill, wraps the `.lk-kbd` CSS atom.
 *
 * A subtle press micro-interaction (`.lk-kbd-motion`) is layered on and
 * disabled under `prefers-reduced-motion`. Public API unchanged.
 */
export const Kbd = ({ className, children, ...rest }: KbdProps) => {
  const reduced = useReducedMotion();
  return (
    <span className={cn('lk-kbd', !reduced && 'lk-kbd-motion', className)} data-motion={reduced ? 'reduce' : 'full'} {...rest}>
      {children}
    </span>
  );
};

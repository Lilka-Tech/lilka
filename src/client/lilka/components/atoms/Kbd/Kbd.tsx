import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/client/lilka/lib/utils';

export interface KbdProps extends HTMLAttributes<HTMLSpanElement> {
  children: ReactNode;
}

/**
 * Kbd — keyboard hint pill, wraps the `.lk-kbd` CSS atom.
 */
export const Kbd = ({ className, children, ...rest }: KbdProps) => {
  return (
    <span className={cn('lk-kbd', className)} {...rest}>
      {children}
    </span>
  );
};

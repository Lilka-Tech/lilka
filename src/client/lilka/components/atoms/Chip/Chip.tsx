import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/client/lilka/lib/utils';

export type ChipTone = 'default' | 'accent' | 'ok' | 'run' | 'err' | 'info';

export interface ChipProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: ChipTone;
  leftIcon?: ReactNode;
}

/**
 * Chip — wraps the `.lk-chip` CSS atom from `globals.css`.
 * The default tone has no modifier; all others map to `lk-<tone>`.
 */
export const Chip = ({ tone = 'default', leftIcon, className, children, ...rest }: ChipProps) => {
  return (
    <span className={cn('lk-chip', tone !== 'default' && `lk-${tone}`, className)} {...rest}>
      {leftIcon}
      {children}
    </span>
  );
};

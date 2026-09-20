import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { cn } from '@/client/lilka/lib/utils';

export interface ToggleFilterChipProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  active?: boolean;
  children: ReactNode;
}

/** Filter pill — chip styling with optional hover motion and `aria-pressed`. */
export function ToggleFilterChip({ active = false, className, children, type, ...rest }: ToggleFilterChipProps) {
  const reduced = useReducedMotion();
  return (
    <button
      type={type ?? 'button'}
      aria-pressed={active}
      data-active={active ? 'true' : undefined}
      className={cn('lk-toggle-chip', !reduced && 'lk-chip-motion', className)}
      data-motion={reduced ? 'reduce' : 'full'}
      {...rest}
    >
      {children}
    </button>
  );
}

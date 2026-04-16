import type React from 'react';
import { cn } from '@/client/lilka/lib/utils';

export interface CardProps {
  children: React.ReactNode;
  variant?: 'default' | 'outlined' | 'elevated';
  className?: string;
  onClick?: () => void;
}

const VARIANT_CLASSES: Record<NonNullable<CardProps['variant']>, string> = {
  default: 'bg-[var(--surface-container)]',
  outlined: 'bg-transparent border border-[var(--outline-variant)]',
  elevated: 'bg-[var(--surface-container-high)] shadow-[var(--shadow-lg)]',
};

const CLICKABLE_BASE =
  'cursor-pointer transition-[background-color,border-color,box-shadow] duration-[80ms] ease-out ' +
  'hover:bg-[var(--surface-container-high)] hover:border-[var(--outline)] hover:shadow-[var(--shadow-sm)]';

const CLICKABLE_OUTLINED_OVERRIDE = 'hover:bg-[var(--surface-container)] hover:border-[var(--outline)]';

export const Card: React.FC<CardProps> = ({ children, variant = 'default', className = '', onClick }) => {
  const baseClassName = cn(
    // `lilka-card` kept as an unstyled marker consumed by external selectors
    // (e.g. TasksDashboard.css uses `.lilka-card:hover .task-card-id`).
    'lilka-card',
    'flex flex-col gap-[var(--spacing-2)] rounded-[var(--radius-lg)] p-[var(--spacing-3)] transition-all duration-200 ease',
    VARIANT_CLASSES[variant],
    onClick && CLICKABLE_BASE,
    onClick && variant === 'outlined' && CLICKABLE_OUTLINED_OVERRIDE,
    className,
  );

  if (onClick) {
    return (
      <button type="button" className={cn(baseClassName, 'text-left')} onClick={onClick}>
        {children}
      </button>
    );
  }

  return <div className={baseClassName}>{children}</div>;
};

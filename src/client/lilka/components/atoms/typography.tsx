import type React from 'react';
import type { HTMLAttributes } from 'react';
import { cn } from '@/client/lilka/lib/utils';

export type TypographyVariant = 'display' | 'title' | 'subtitle' | 'body' | 'label' | 'code';
export type TypographyColor = 'primary' | 'secondary' | 'surface' | 'surface-variant' | 'error';

export interface TypographyProps extends HTMLAttributes<HTMLElement> {
  variant?: TypographyVariant;
  as?: React.ElementType;
  color?: TypographyColor;
}

const VARIANT_CLASSES: Record<TypographyVariant, string> = {
  display: 'text-2xl font-bold tracking-tight',
  title: 'text-lg font-semibold',
  subtitle: 'text-[0.9375rem] font-medium',
  body: 'text-base font-normal leading-normal',
  label: 'text-sm font-medium tracking-[0.01em]',
  code: 'font-mono text-sm',
};

const COLOR_CLASSES: Record<TypographyColor, string> = {
  primary: 'text-primary',
  secondary: 'text-secondary',
  surface: 'text-[var(--on-surface)]',
  'surface-variant': 'text-[var(--on-surface-variant)]',
  error: 'text-[var(--error)]',
};

const DEFAULT_TAG: Record<TypographyVariant, React.ElementType> = {
  display: 'h1',
  title: 'h2',
  subtitle: 'h3',
  body: 'p',
  label: 'span',
  code: 'code',
};

export const Typography: React.FC<TypographyProps> = ({
  variant = 'body',
  color = 'surface',
  as,
  className,
  children,
  ...props
}) => {
  const Component = as ?? DEFAULT_TAG[variant];
  return (
    <Component
      className={cn('m-0 font-sans', VARIANT_CLASSES[variant], COLOR_CLASSES[color], className)}
      {...props}
    >
      {children}
    </Component>
  );
};

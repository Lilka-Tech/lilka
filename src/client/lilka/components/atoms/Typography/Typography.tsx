import type React from 'react';
import type { HTMLAttributes } from 'react';
import './Typography.css';

export interface TypographyProps extends HTMLAttributes<HTMLElement> {
  variant?: 'display' | 'title' | 'subtitle' | 'body' | 'label' | 'code';
  as?: React.ElementType;
  color?: 'primary' | 'secondary' | 'surface' | 'surface-variant' | 'error';
}

export const Typography: React.FC<TypographyProps> = ({
  variant = 'body',
  color = 'surface',
  as,
  className = '',
  children,
  ...props
}) => {
  const Component =
    as ||
    (variant === 'display'
      ? 'h1'
      : variant === 'title'
        ? 'h2'
        : variant === 'subtitle'
          ? 'h3'
          : variant === 'label'
            ? 'span'
            : variant === 'code'
              ? 'code'
              : 'p');
  return (
    <Component
      className={`lilka-typography variant-${variant} color-${color} ${className}`}
      {...props}
    >
      {children}
    </Component>
  );
};

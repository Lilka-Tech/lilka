import type { SelectHTMLAttributes } from 'react';
import { cn } from '@/client/lilka/lib/utils';
import { SELECT_CLASS, selectStyle } from '@/client/lilka/components/molecules/inputStyle';

export type SelectProps = SelectHTMLAttributes<HTMLSelectElement>;

export function Select({ className, style, ...props }: SelectProps) {
  return <select className={cn(SELECT_CLASS, className)} style={{ ...selectStyle, ...style }} {...props} />;
}

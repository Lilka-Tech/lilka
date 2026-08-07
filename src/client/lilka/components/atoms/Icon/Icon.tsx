import type { SVGAttributes } from 'react';
import { cn } from '@/client/lilka/lib/utils';
import { type IconName, iconMap } from './iconMap';

export type IconSize = 'sm' | 'md' | 'lg';

export interface IconProps extends SVGAttributes<SVGSVGElement> {
  name: IconName;
  size?: IconSize;
}

/**
 * Icon — single entry point for all glyphs. Looks up `name` in the
 * `iconMap` registry and renders the underlying lucide (or custom) component
 * with the `.lk-i` stroke defaults from `globals.css`.
 */
export const Icon = ({ name, size = 'md', className, ...rest }: IconProps) => {
  const Component = iconMap[name] ?? iconMap.Box;
  const sizeClass = size === 'sm' ? 'lk-i lk-i-sm' : size === 'lg' ? 'lk-i lk-i-lg' : 'lk-i';
  return <Component className={cn(sizeClass, className)} {...rest} />;
};

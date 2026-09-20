import { type CSSProperties, type ElementType, type ReactNode, useEffect, useState } from 'react';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { cn } from '@/client/lilka/lib/utils';
import { motionDurations, motionEasings } from './motion-tokens';

export interface RevealProps {
  children: ReactNode;
  /** Element to render as the wrapper. Defaults to a div. */
  as?: ElementType;
  /** Entry delay in milliseconds. */
  delay?: number;
  /** Opt out of animation without changing reduced-motion state. */
  disabled?: boolean;
  className?: string;
  style?: CSSProperties;
  /** Forwarded to the wrapper element (e.g. role, aria-*). */
  role?: string;
  'aria-label'?: string;
  'aria-live'?: 'off' | 'polite' | 'assertive';
}

/**
 * Thin entry wrapper. When motion is allowed it fades/rises its children in via
 * CSS transition (opacity + transform, so it never shifts layout). When
 * `prefers-reduced-motion` is active or `disabled` is set, it renders children
 * statically with no animation. It never autofocuses or removes children.
 */
export function Reveal({ children, as, delay = 0, disabled = false, className, style, ...rest }: RevealProps) {
  const reduced = useReducedMotion();
  const animate = !reduced && !disabled;
  const [shown, setShown] = useState(!animate);

  useEffect(() => {
    if (!animate) {
      setShown(true);
      return;
    }
    const id = window.setTimeout(() => setShown(true), delay);
    return () => window.clearTimeout(id);
  }, [animate, delay]);

  const Component = (as ?? 'div') as ElementType;
  const motionStyle: CSSProperties = animate
    ? {
        opacity: shown ? 1 : 0,
        transform: shown ? 'none' : 'translateY(8px)',
        transition: `opacity ${motionDurations.base}ms ${motionEasings.out}, transform ${motionDurations.base}ms ${motionEasings.out}`,
      }
    : {};

  return (
    <Component className={cn(className)} data-motion={animate ? 'reveal' : 'static'} style={{ ...motionStyle, ...style }} {...rest}>
      {children}
    </Component>
  );
}

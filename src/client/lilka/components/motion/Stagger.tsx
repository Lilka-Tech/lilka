import { Children, type ReactNode } from 'react';
import { motionDurations } from './motion-tokens';
import { Reveal } from './Reveal';

export interface StaggerProps {
  children: ReactNode;
  /** Delay increment between successive children, in milliseconds. */
  gap?: number;
  /** Opt out of animation without changing reduced-motion state. */
  disabled?: boolean;
}

/**
 * Applies an incremental entry delay across its children by wrapping each in a
 * `Reveal`. `Reveal` already collapses to a static render under
 * `prefers-reduced-motion`, so the whole list becomes static in that mode.
 */
export function Stagger({ children, gap = motionDurations.fast, disabled = false }: StaggerProps) {
  const items = Children.toArray(children);
  return (
    <>
      {items.map((child, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: order is stable within a stagger group
        <Reveal key={index} delay={disabled ? 0 : index * gap} disabled={disabled}>
          {child}
        </Reveal>
      ))}
    </>
  );
}

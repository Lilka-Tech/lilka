import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { cn } from '@/client/lilka/lib/utils';

export type DotStatus = 'default' | 'ok' | 'run' | 'err' | 'idle';

export interface DotProps {
  status?: DotStatus;
  className?: string;
  /** Optional accessible label (renders as `aria-label`). */
  ariaLabel?: string;
}

/**
 * Dot — status indicator dot. Wraps the `.lk-dot` CSS atom.
 * `run` pulses via the CSS animation defined in `globals.css`; the pulse is
 * disabled under `prefers-reduced-motion` (component sets `data-motion` and the
 * CSS media guard stops the animation), keeping the color legible.
 */
export const Dot = ({ status = 'default', className, ariaLabel }: DotProps) => {
  const reduced = useReducedMotion();
  const motionAttr = reduced ? 'reduce' : 'full';
  const classes = cn('lk-dot', status !== 'default' && `lk-${status}`, className);
  if (ariaLabel) {
    return <span role="img" aria-label={ariaLabel} data-motion={motionAttr} className={classes} />;
  }
  return <span aria-hidden="true" data-motion={motionAttr} className={classes} />;
};

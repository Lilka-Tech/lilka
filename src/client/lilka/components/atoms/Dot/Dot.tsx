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
 * `run` automatically pulses via the CSS animation defined in `atoms.css`.
 */
export const Dot = ({ status = 'default', className, ariaLabel }: DotProps) => {
  if (ariaLabel) {
    return <span role="img" aria-label={ariaLabel} className={cn('lk-dot', status !== 'default' && `lk-${status}`, className)} />;
  }
  return <span aria-hidden="true" className={cn('lk-dot', status !== 'default' && `lk-${status}`, className)} />;
};

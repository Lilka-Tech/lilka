import type React from 'react';
import { cn } from '@/client/lilka/lib/utils';

interface ModalityBadgesProps {
  inputModalities: string[] | null;
  outputModalities: string[] | null;
  compact?: boolean;
}

const BADGE_CLASS =
  'whitespace-nowrap rounded-full border border-[var(--outline-variant)] bg-transparent px-1.5 py-px text-[10px] font-medium capitalize text-[var(--on-surface-variant)]';

const LABEL_CLASS =
  'min-w-[44px] text-[10px] font-bold uppercase tracking-[0.04em] text-[var(--on-surface-variant)]';

export const ModalityBadges: React.FC<ModalityBadgesProps> = ({
  inputModalities,
  outputModalities,
  compact = false,
}) => {
  const hasInput = inputModalities && inputModalities.length > 0;
  const hasOutput = outputModalities && outputModalities.length > 0;

  if (!hasInput && !hasOutput) return null;

  if (compact) {
    return (
      <div className="flex flex-row flex-wrap gap-[var(--spacing-1)]">
        {inputModalities?.map((mod) => (
          <span key={mod} className={BADGE_CLASS}>
            {mod}
          </span>
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-[var(--spacing-1)]">
      {hasInput && (
        <div className="flex items-center gap-[var(--spacing-1)]">
          <span className={LABEL_CLASS}>Input</span>
          {inputModalities.map((mod) => (
            <span key={`in-${mod}`} className={BADGE_CLASS}>
              {mod}
            </span>
          ))}
        </div>
      )}
      {hasOutput && (
        <div className="flex items-center gap-[var(--spacing-1)]">
          <span className={LABEL_CLASS}>Output</span>
          {outputModalities.map((mod) => (
            <span key={`out-${mod}`} className={cn(BADGE_CLASS)}>
              {mod}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

import type React from 'react';
import { Typography } from '@/client/lilka/components/ui/typography';
import { useReducedMotion } from '@/client/lilka/hooks/useReducedMotion';
import { t as uiText } from '@/client/lilka/i18n';
import { cn } from '@/client/lilka/lib/utils';

export interface TabItemProps {
  label: string;
  active?: boolean;
  onClick?: () => void;
  controlsId?: string;
}

export const TabItem: React.FC<TabItemProps> = ({ label, active, onClick, controlsId }) => {
  const reduced = useReducedMotion();
  const labelText = label.trim() || uiText('components.tab.13a169');
  return (
    <button
      type="button"
      role="tab"
      aria-selected={Boolean(active)}
      aria-controls={controlsId}
      tabIndex={active ? 0 : -1}
      title={labelText}
      data-motion={reduced ? 'reduce' : 'full'}
      className={cn(
        'lilka-tab-item',
        '-mb-px min-h-11 min-w-11 cursor-pointer select-none whitespace-nowrap border-0 bg-transparent',
        'max-w-full px-[var(--spacing-3)] py-[var(--spacing-2)]',
        'text-xs border-b border-transparent',
        !reduced && 'lk-tab-motion',
        active ? 'active text-[var(--on-surface)] border-b-[var(--on-surface)]' : 'text-[var(--on-surface-variant)] hover:text-[var(--on-surface)]',
      )}
      onClick={onClick}
    >
      <Typography variant="label" className="block min-w-0 truncate">
        {labelText}
      </Typography>
    </button>
  );
};

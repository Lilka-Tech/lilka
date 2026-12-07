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
        'max-w-full px-3 py-2',
        'text-xs border-b border-transparent',
        !reduced && 'lk-tab-motion',
        active ? 'active text-[var(--lk-fg)] border-b-[var(--lk-fg)]' : 'text-[var(--lk-fg-3)] hover:text-[var(--lk-fg)]',
      )}
      onClick={onClick}
    >
      <Typography variant="label" className="block min-w-0 truncate">
        {labelText}
      </Typography>
    </button>
  );
};

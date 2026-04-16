import type React from 'react';
import { Typography } from '@/client/lilka/components/ui/typography';
import { cn } from '@/client/lilka/lib/utils';

export interface TabItemProps {
  label: string;
  active?: boolean;
  onClick?: () => void;
}

export const TabItem: React.FC<TabItemProps> = ({ label, active, onClick }) => {
  return (
    <button
      type="button"
      className={cn(
        'lilka-tab-item',
        '-mb-px cursor-pointer select-none whitespace-nowrap border-0 bg-transparent',
        'px-[var(--spacing-3)] py-[var(--spacing-1-5)]',
        'text-xs border-b border-transparent',
        'transition-[color,border-color] duration-[80ms] ease-out',
        active ? 'active text-[var(--on-surface)] border-b-[var(--on-surface)]' : 'text-[var(--on-surface-variant)] hover:text-[var(--on-surface)]',
      )}
      onClick={onClick}
    >
      <Typography variant="label">{label}</Typography>
    </button>
  );
};

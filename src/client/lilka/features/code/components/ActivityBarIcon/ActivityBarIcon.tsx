import type { ReactNode } from 'react';
import { cn } from '@/client/lilka/lib/utils';

interface ActivityBarIconProps {
  icon: ReactNode;
  label: string;
  isActive: boolean;
  onClick: () => void;
}

export function ActivityBarIcon({ icon, label, isActive, onClick }: ActivityBarIconProps) {
  return (
    <button
      className={cn(
        'flex h-6 w-7 cursor-pointer items-center justify-center rounded-[var(--radius-sm)] border-none bg-transparent text-base text-[color:var(--on-surface-variant)] [transition:background_var(--transition-fast),color_var(--transition-fast)]',
        'hover:bg-[color:var(--surface-container-high)] hover:text-[color:var(--on-surface)]',
        isActive && 'bg-[color:var(--surface-container-high)] text-[color:var(--on-surface)]',
      )}
      onClick={onClick}
      title={label}
      type="button"
    >
      {icon}
    </button>
  );
}

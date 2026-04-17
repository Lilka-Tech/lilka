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
        'relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-sm border-none bg-transparent text-fg-muted transition-colors duration-fast ease-out',
        'hover:text-fg',
        isActive && 'text-accent before:absolute before:left-0 before:top-1/2 before:h-6 before:w-[2px] before:-translate-y-1/2 before:bg-accent',
      )}
      onClick={onClick}
      title={label}
      type="button"
    >
      {icon}
    </button>
  );
}

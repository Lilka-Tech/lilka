import type React from 'react';
import { Icon, type IconProps } from '@/client/lilka/components/ui/icon';
import { Typography } from '@/client/lilka/components/ui/typography';
import { cn } from '@/client/lilka/lib/utils';

export interface FileItemProps {
  name: string;
  type: 'folder' | 'file';
  icon?: IconProps['name'];
  active?: boolean;
  onClick?: () => void;
}

export const FileItem: React.FC<FileItemProps> = ({ name, type, icon, active, onClick }) => {
  const iconName = icon ?? (type === 'folder' ? 'folder' : 'file');
  const content = (
    <>
      <Icon name={iconName} className="text-secondary" />
      <Typography variant="body" className="text-[var(--on-surface)]">
        {name}
      </Typography>
    </>
  );
  const className = cn(
    'flex select-none items-center gap-[var(--spacing-3)] rounded-[var(--radius-sm)] px-[var(--spacing-3)] py-[var(--spacing-2)] transition-all duration-200',
    onClick && 'cursor-pointer border-0 bg-transparent text-left hover:bg-surface-container-high',
    active && 'border-l-2 border-accent bg-[var(--accent-container)] pl-[calc(var(--spacing-3)-2px)]',
  );
  if (onClick) {
    return (
      <button type="button" className={cn('w-full', className)} onClick={onClick}>
        {content}
      </button>
    );
  }
  return <div className={className}>{content}</div>;
};

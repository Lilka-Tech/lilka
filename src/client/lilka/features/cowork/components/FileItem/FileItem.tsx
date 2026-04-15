import type React from 'react';
import { Icon, type IconProps } from '@/client/lilka/components/atoms/Icon';
import { Typography } from '@/client/lilka/components/atoms/typography';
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
  return (
    <div
      className={cn(
        'flex cursor-pointer select-none items-center gap-[var(--spacing-3)] rounded-[var(--radius-sm)] px-[var(--spacing-3)] py-[var(--spacing-2)] transition-all duration-200',
        'hover:bg-surface-container-high',
        active &&
          'border-l-2 border-accent bg-[var(--accent-container)] pl-[calc(var(--spacing-3)-2px)]',
      )}
      onClick={onClick}
    >
      <Icon name={iconName} className="text-secondary" />
      <Typography variant="body" className="text-[var(--on-surface)]">
        {name}
      </Typography>
    </div>
  );
};

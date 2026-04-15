import type React from 'react';
import { Icon, type IconProps } from '@/client/lilka/components/atoms/Icon';
import { Typography } from '@/client/lilka/components/atoms/typography';
import { Button } from '@/client/lilka/components/ui/button';
import { usePanel } from '../pages/Workspace/WorkspaceContext';

export interface PanelHeaderProps {
  title: string;
  icon?: IconProps['name'];
  onActionClick?: () => void;
  actionLabel?: string;
  onBack?: () => void;
  children?: React.ReactNode;
}

export const PanelHeader: React.FC<PanelHeaderProps> = ({
  title,
  icon,
  onActionClick,
  actionLabel,
  onBack,
  children,
}) => {
  const { isRightSidebarOpen, toggleRightSidebar } = usePanel();

  return (
    <div className="flex shrink-0 items-center justify-between border-b border-[var(--outline-variant)] bg-surface-basis px-[var(--spacing-4)] py-[var(--spacing-3)]">
      <div className="flex items-center gap-[var(--spacing-3)]">
        {onBack && (
          <Button variant="ghost" size="sm" onClick={onBack} className="back-button">
            <Icon name="arrow-left" size={18} />
          </Button>
        )}
        {icon && <Icon name={icon} size={20} className="text-[var(--on-surface-variant)]" />}
        <Typography variant="title">{title}</Typography>
      </div>
      {children && (
        <div className="flex items-center gap-[var(--spacing-1)]">{children}</div>
      )}
      <div className="flex items-center gap-[var(--spacing-2)]">
        {onActionClick && actionLabel && (
          <Button variant="primary" size="sm" onClick={onActionClick}>
            {actionLabel}
          </Button>
        )}
        <button
          className="flex items-center justify-center rounded-[var(--radius-sm)] border-none bg-transparent p-[var(--spacing-2)] text-[var(--on-surface-variant)] transition-colors duration-[var(--transition-fast)] hover:bg-surface-container-high hover:text-[var(--on-surface)]"
          onClick={toggleRightSidebar}
          type="button"
          aria-label={isRightSidebarOpen ? 'Recolher chat' : 'Expandir chat'}
        >
          <Icon name={isRightSidebarOpen ? 'panel-right' : 'menu'} size={18} />
        </button>
      </div>
    </div>
  );
};

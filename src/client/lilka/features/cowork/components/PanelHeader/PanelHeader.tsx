import type React from 'react';
import { Button } from '@/client/lilka/components/ui/button';
import { Icon, type IconProps } from '@/client/lilka/components/ui/icon';
import { usePanel } from '../pages/Workspace/WorkspaceContext';

export interface PanelHeaderProps {
  title: string;
  subtitle?: string;
  icon?: IconProps['name'];
  onActionClick?: () => void;
  actionLabel?: string;
  onBack?: () => void;
  children?: React.ReactNode;
}

export const PanelHeader: React.FC<PanelHeaderProps> = ({ title, subtitle, icon, onActionClick, actionLabel, onBack, children }) => {
  const { isRightSidebarOpen, toggleRightSidebar } = usePanel();

  return (
    <div className="flex shrink-0 items-center justify-between gap-4 border-b border-border bg-bg px-4 py-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="flex items-center gap-3">
          {onBack && (
            <Button variant="ghost" size="sm" onClick={onBack} className="back-button">
              <Icon name="arrow-left" size={18} />
            </Button>
          )}
          {icon && <Icon name={icon} size={18} className="text-fg-muted" />}
          <h2 className="m-0 truncate font-display text-xl leading-tight text-fg">{title}</h2>
        </div>
        {subtitle && <p className="m-0 truncate font-editorial text-sm italic text-fg-muted">{subtitle}</p>}
      </div>
      {children && <div className="flex items-center gap-2">{children}</div>}
      <div className="flex items-center gap-2">
        {onActionClick && actionLabel && (
          <Button variant="primary" size="sm" onClick={onActionClick}>
            {actionLabel}
          </Button>
        )}
        <button
          className="flex items-center justify-center rounded-sm border-none bg-transparent p-2 text-fg-muted transition duration-fast ease-out hover:bg-surface hover:text-fg"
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

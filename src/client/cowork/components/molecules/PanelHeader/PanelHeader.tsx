import type React from 'react';
import { Button } from '@/client/shared/components/atoms/Button';
import { Icon, type IconProps } from '@/client/shared/components/atoms/Icon';
import { Typography } from '@/client/shared/components/atoms/Typography';
import { usePanel } from '../../pages/Workspace/WorkspaceContext';
import './PanelHeader.css';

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
    <div className="lilka-panel-header">
      <div className="panel-title-group">
        {onBack && (
          <Button variant="ghost" size="sm" onClick={onBack} className="back-button">
            <Icon name="arrow-left" size={18} />
          </Button>
        )}
        {icon && <Icon name={icon} size={20} className="panel-icon" />}
        <Typography variant="title">{title}</Typography>
      </div>
      {children && <div className="panel-center-group">{children}</div>}
      <div className="panel-actions-group">
        {onActionClick && actionLabel && (
          <Button variant="primary" size="sm" onClick={onActionClick}>
            {actionLabel}
          </Button>
        )}
        <button
          className="panel-sidebar-toggle"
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

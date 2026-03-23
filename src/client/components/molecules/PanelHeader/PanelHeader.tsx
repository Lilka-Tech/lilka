import type React from 'react';
import { Button } from '../../atoms/Button/Button';
import { Icon } from '../../atoms/Icon/Icon';
import { Typography } from '../../atoms/Typography/Typography';
import './PanelHeader.css';

export interface PanelHeaderProps {
  title: string;
  icon?: 'folder' | 'code' | 'search' | 'sparkles';
  onActionClick?: () => void;
  actionLabel?: string;
  onBack?: () => void;
}

export const PanelHeader: React.FC<PanelHeaderProps> = ({
  title,
  icon,
  onActionClick,
  actionLabel,
  onBack,
}) => {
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
      {onActionClick && actionLabel && (
        <Button variant="secondary" size="sm" onClick={onActionClick}>
          {actionLabel}
        </Button>
      )}
    </div>
  );
};

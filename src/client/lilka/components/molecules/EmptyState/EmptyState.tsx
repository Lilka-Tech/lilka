import type React from 'react';
import { Icon, type IconProps } from '../../atoms/Icon/Icon';
import { Typography } from '../../atoms/Typography/Typography';

interface EmptyStateProps {
  icon: IconProps['name'];
  title: string;
  subtitle: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({ icon, title, subtitle }) => (
  <div className="dashboard-empty-state">
    <Icon name={icon} size={48} className="empty-state-icon" />
    <Typography variant="body" color="surface-variant">
      {title}
    </Typography>
    <Typography variant="label" color="surface-variant">
      {subtitle}
    </Typography>
  </div>
);

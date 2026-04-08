import type React from 'react';
import { Icon, type IconProps } from '@/client/shared/components/atoms/Icon';
import { Typography } from '@/client/shared/components/atoms/Typography';
import './FileItem.css';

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
    <div className={`lilka-file-item ${active ? 'active' : ''}`} onClick={onClick}>
      <Icon name={iconName} className="file-icon" />
      <Typography variant="body" className="file-name">
        {name}
      </Typography>
    </div>
  );
};

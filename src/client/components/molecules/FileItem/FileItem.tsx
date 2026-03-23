import type React from 'react';
import { Icon } from '../../atoms/Icon/Icon';
import { Typography } from '../../atoms/Typography/Typography';
import './FileItem.css';

export interface FileItemProps {
  name: string;
  type: 'folder' | 'file';
  active?: boolean;
  onClick?: () => void;
}

export const FileItem: React.FC<FileItemProps> = ({ name, type, active, onClick }) => {
  return (
    <div className={`lilka-file-item ${active ? 'active' : ''}`} onClick={onClick}>
      <Icon name={type === 'folder' ? 'folder' : 'file'} className="file-icon" />
      <Typography variant="body" className="file-name">
        {name}
      </Typography>
    </div>
  );
};

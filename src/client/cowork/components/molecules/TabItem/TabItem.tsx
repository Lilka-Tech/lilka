import type React from 'react';
import { Typography } from '@/client/shared/components/atoms/Typography';
import './TabItem.css';

export interface TabItemProps {
  label: string;
  active?: boolean;
  onClick?: () => void;
}

export const TabItem: React.FC<TabItemProps> = ({ label, active, onClick }) => {
  return (
    <div className={`lilka-tab-item ${active ? 'active' : ''}`} onClick={onClick}>
      <Typography variant="label">{label}</Typography>
    </div>
  );
};

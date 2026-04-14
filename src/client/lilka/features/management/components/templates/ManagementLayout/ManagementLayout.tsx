import type React from 'react';
import './ManagementLayout.css';

export interface ManagementLayoutProps {
  sidebar: React.ReactNode;
  content: React.ReactNode;
}

export const ManagementLayout: React.FC<ManagementLayoutProps> = ({ sidebar, content }) => {
  return (
    <div className="management-layout">
      {sidebar}
      <div className="management-layout__content">{content}</div>
    </div>
  );
};

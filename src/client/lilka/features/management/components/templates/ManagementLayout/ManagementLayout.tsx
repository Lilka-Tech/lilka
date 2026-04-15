import type React from 'react';

export interface ManagementLayoutProps {
  sidebar: React.ReactNode;
  content: React.ReactNode;
}

export const ManagementLayout: React.FC<ManagementLayoutProps> = ({ sidebar, content }) => {
  return (
    <div className="flex h-full bg-[var(--surface-basis)]">
      {sidebar}
      <div className="flex-1 overflow-auto">{content}</div>
    </div>
  );
};

import type React from 'react';

export interface ChatLayoutProps {
  panel: React.ReactNode;
}

export const ChatLayout: React.FC<ChatLayoutProps> = ({ panel }) => {
  return (
    <div className="flex h-full flex-col bg-[var(--surface-basis)]">
      <div className="flex flex-1 overflow-hidden">
        <div className="h-full w-full">{panel}</div>
      </div>
    </div>
  );
};

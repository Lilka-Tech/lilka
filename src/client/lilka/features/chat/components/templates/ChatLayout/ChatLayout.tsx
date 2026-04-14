import type React from 'react';
import './ChatLayout.css';

export interface ChatLayoutProps {
  panel: React.ReactNode;
}

export const ChatLayout: React.FC<ChatLayoutProps> = ({ panel }) => {
  return (
    <div className="chat-layout">
      <div className="chat-layout__container">
        <div className="chat-layout__panel">{panel}</div>
      </div>
    </div>
  );
};

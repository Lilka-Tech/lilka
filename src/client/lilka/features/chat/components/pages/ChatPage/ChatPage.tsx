import type React from 'react';
import { AgentHistorySidebar } from '../../../../cowork/components/organisms/ChatThread/AgentHistorySidebar';
import { ChatLayout } from '../../templates/ChatLayout/ChatLayout';

export const ChatPageContent: React.FC = () => {
  return <ChatLayout panel={<AgentHistorySidebar />} />;
};

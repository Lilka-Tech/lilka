import { AgentHistorySidebar } from '@client/lilka/features/cowork/components/organisms/ChatThread/AgentHistorySidebar';
import type React from 'react';
import { ChatLayout } from '../../templates/ChatLayout/ChatLayout';

export const ChatPageContent: React.FC = () => {
  return <ChatLayout panel={<AgentHistorySidebar />} />;
};

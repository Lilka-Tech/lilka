import { ChatPage } from '@/client/lilka/features/chat/ChatPage';
import { useActiveProject } from '../contexts/ActiveProjectContext';

export function ProjectChatPage() {
  const { scope } = useActiveProject();
  if (!scope) return null;
  return <ChatPage projectScope={scope} />;
}

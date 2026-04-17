import { ErrorBoundary } from '@client/lilka/components/molecules/ErrorBoundary';
import { WorkspaceProvider } from '../cowork/components/pages/Workspace/WorkspaceContext';
import { ChatPageContent } from './components/pages/ChatPage/ChatPage';

export function ChatPage() {
  return (
    <ErrorBoundary name="ChatPage">
      <WorkspaceProvider>
        <ChatPageContent />
      </WorkspaceProvider>
    </ErrorBoundary>
  );
}

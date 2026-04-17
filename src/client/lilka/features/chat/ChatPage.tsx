import { ChatPageContent } from './components/pages/ChatPage/ChatPage';
import { WorkspaceProvider } from '../cowork/components/pages/Workspace/WorkspaceContext';
import { ErrorBoundary } from '@client/lilka/components/molecules/ErrorBoundary';

export function ChatPage() {
  return (
    <ErrorBoundary name="ChatPage">
      <WorkspaceProvider>
        <ChatPageContent />
      </WorkspaceProvider>
    </ErrorBoundary>
  );
}

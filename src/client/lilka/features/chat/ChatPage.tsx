import { ChatPageContent } from './components/pages/ChatPage/ChatPage';
import { ErrorBoundary } from '@client/lilka/components/molecules/ErrorBoundary';

export function ChatPage() {
  return (
    <ErrorBoundary name="ChatPage">
      <ChatPageContent />
    </ErrorBoundary>
  );
}

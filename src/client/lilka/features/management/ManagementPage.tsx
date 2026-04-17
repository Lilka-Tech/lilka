import { ErrorBoundary } from '@client/lilka/components/molecules/ErrorBoundary';
import { WorkspaceProvider } from '../cowork/components/pages/Workspace/WorkspaceContext';
import { ManagementPageContent } from './components/pages/ManagementPage/ManagementPage';

export function ManagementPage() {
  return (
    <ErrorBoundary name="ManagementPage">
      <WorkspaceProvider>
        <ManagementPageContent />
      </WorkspaceProvider>
    </ErrorBoundary>
  );
}

import { ManagementPageContent } from './components/pages/ManagementPage/ManagementPage';
import { WorkspaceProvider } from '../cowork/components/pages/Workspace/WorkspaceContext';
import { ErrorBoundary } from '@client/lilka/components/molecules/ErrorBoundary';

export function ManagementPage() {
  return (
    <ErrorBoundary name="ManagementPage">
      <WorkspaceProvider>
        <ManagementPageContent />
      </WorkspaceProvider>
    </ErrorBoundary>
  );
}

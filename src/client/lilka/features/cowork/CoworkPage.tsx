import { ErrorBoundary } from '@client/lilka/components/molecules/ErrorBoundary';
import { WorkspaceContent } from './components/pages/Workspace/Workspace';
import { WorkspaceProvider } from './components/pages/Workspace/WorkspaceContext';

export function CoworkPage() {
  return (
    <ErrorBoundary name="CoworkPage">
      <WorkspaceProvider>
        <WorkspaceContent />
      </WorkspaceProvider>
    </ErrorBoundary>
  );
}

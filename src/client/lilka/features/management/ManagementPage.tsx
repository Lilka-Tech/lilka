import { ManagementPageContent } from './components/pages/ManagementPage/ManagementPage';
import { ErrorBoundary } from '@client/lilka/components/molecules/ErrorBoundary';

export function ManagementPage() {
  return (
    <ErrorBoundary name="ManagementPage">
      <ManagementPageContent />
    </ErrorBoundary>
  );
}

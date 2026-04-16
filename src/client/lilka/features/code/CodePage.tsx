import { Workspace } from './components/pages/Workspace/Workspace';
import { EditorProvider } from './contexts/EditorContext';
import { ProjectProvider } from './contexts/ProjectContext';
import { TerminalProvider } from './contexts/TerminalContext';
import { ErrorBoundary } from '@client/lilka/components/molecules/ErrorBoundary';

export function CodePage() {
  return (
    <ErrorBoundary name="CodePage">
      <ProjectProvider>
        <EditorProvider>
          <TerminalProvider>
            <Workspace />
          </TerminalProvider>
        </EditorProvider>
      </ProjectProvider>
    </ErrorBoundary>
  );
}

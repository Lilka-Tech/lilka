import { AppShell } from './layouts/AppShell';
import { AppModeProvider } from './contexts/AppModeContext';
import { AuthProvider } from './contexts/AuthContext';
import { EditorProvider } from './features/code/contexts/EditorContext';
import { ProjectProvider } from './features/code/contexts/ProjectContext';
import { TerminalProvider } from './features/code/contexts/TerminalContext';
import { WorkspaceProvider } from './features/cowork/components/pages/Workspace/WorkspaceContext';
import { TRPCProvider } from './service';

export function App() {
  return (
    <TRPCProvider>
      <AuthProvider>
        <AppModeProvider>
          <ProjectProvider>
            <EditorProvider>
              <TerminalProvider>
                <WorkspaceProvider>
                  <AppShell />
                </WorkspaceProvider>
              </TerminalProvider>
            </EditorProvider>
          </ProjectProvider>
        </AppModeProvider>
      </AuthProvider>
    </TRPCProvider>
  );
}

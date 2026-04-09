import { AppShell } from './components/shell/AppShell';
import { AppModeProvider } from './contexts/AppModeContext';
import { AuthProvider } from './contexts/AuthContext';
import { EditorProvider } from './modes/code/contexts/EditorContext';
import { ProjectProvider } from './modes/code/contexts/ProjectContext';
import { TerminalProvider } from './modes/code/contexts/TerminalContext';
import { WorkspaceProvider } from './modes/cowork/components/pages/Workspace/WorkspaceContext';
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

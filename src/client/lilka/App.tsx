import { AppModeProvider } from './contexts/AppModeContext';
import { AuthProvider } from './contexts/AuthContext';
import { TRPCProvider } from './service';
import { ProjectProvider } from './modes/code/contexts/ProjectContext';
import { EditorProvider } from './modes/code/contexts/EditorContext';
import { TerminalProvider } from './modes/code/contexts/TerminalContext';
import { WorkspaceProvider } from './modes/cowork/components/pages/Workspace/WorkspaceContext';
import { AppShell } from './components/shell/AppShell';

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

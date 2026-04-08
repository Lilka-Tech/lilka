import React from 'react';
import { createRoot } from 'react-dom/client';
import { AuthProvider } from '@/client/shared/contexts/AuthContext';
import { TRPCProvider } from '@/client/shared/service';
import { ProjectProvider } from './contexts/ProjectContext';
import { EditorProvider } from './contexts/EditorContext';
import { TerminalProvider } from './contexts/TerminalContext';
import { Workspace } from './components/pages/Workspace/Workspace';
import '@/client/shared/tokens/tokens.css';

const root = createRoot(document.getElementById('root')!);
root.render(
  <React.StrictMode>
    <TRPCProvider>
      <AuthProvider>
        <ProjectProvider>
          <EditorProvider>
            <TerminalProvider>
              <Workspace />
            </TerminalProvider>
          </EditorProvider>
        </ProjectProvider>
      </AuthProvider>
    </TRPCProvider>
  </React.StrictMode>,
);

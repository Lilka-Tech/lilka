import { type CSSProperties, useCallback, useRef, useState } from 'react';
import { CodeExplorerToolbar } from '@/client/lilka/features/code/components/molecules/CodeExplorerToolbar';
import { CodeEditorArea, type CodeWorkspaceChange } from '@/client/lilka/features/code/components/organisms/CodeEditorArea';
import { CodeExplorer } from '@/client/lilka/features/code/components/organisms/CodeExplorer';
import { EditorTerminalSessionLifetimeOwner } from '@/client/lilka/features/code/components/TerminalSessionLifetimeOwner';
import { EditorProvider, useEditor } from '@/client/lilka/features/code/contexts/EditorContext';
import { ProjectProvider, useProject } from '@/client/lilka/features/code/contexts/ProjectContext';
import { trpc, trpcClient } from '@/client/lilka/service';
import { type ReviewAuxiliaryView, ReviewPanelViewToggle } from './ReviewPanelViewToggle';
import { ReviewTerminalPanel } from './ReviewTerminalPanel';

const explorerShellStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg-2)',
};

const panelBarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-end',
  gap: 6,
  minHeight: 30,
  padding: '3px 8px',
  borderTop: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-2)',
  flexShrink: 0,
};

function WorkspaceFilesPanelContent() {
  const { projectRoot, projectRootStatus, workspaceBoundaryRoot, projectId } = useProject();
  const { openFile, openTerminal } = useEditor();
  const [workspaceChange, setWorkspaceChange] = useState<CodeWorkspaceChange | null>(null);
  const [auxiliaryView, setAuxiliaryView] = useState<ReviewAuxiliaryView>('files');
  const terminalCounter = useRef(0);

  trpc.filesystemWatcherRouter.subscribeFolderChanges.useSubscription(
    { path: projectRoot, recursive: false, projectRoot: workspaceBoundaryRoot },
    {
      enabled: projectRootStatus === 'ready',
      onData: (event: unknown) => {
        const changedPaths = (event as { changedPaths?: unknown } | null)?.changedPaths;
        const paths = Array.isArray(changedPaths) ? changedPaths.filter((path): path is string => typeof path === 'string') : [];
        setWorkspaceChange((current) => ({ version: (current?.version ?? 0) + 1, changedPaths: paths }));
      },
    },
  );

  const activateFiles = useCallback(() => setAuxiliaryView('files'), []);

  const handleExplorerOpenFile = useCallback(
    (path: string) => {
      openFile(path);
      activateFiles();
    },
    [activateFiles, openFile],
  );

  const handleNewTerminal = useCallback(async () => {
    if (!projectId) return;
    try {
      const session = await trpcClient.terminalRouter.createSession.mutate({ cols: 80, rows: 24, projectId });
      terminalCounter.current += 1;
      openTerminal(session.id, `Terminal ${terminalCounter.current}`);
      setAuxiliaryView('terminal');
    } catch (terminalError) {
      console.warn('[workspace-files] failed to create terminal:', terminalError instanceof Error ? terminalError.message : String(terminalError));
      window.alert('Não foi possível abrir o terminal deste workspace.');
    }
  }, [openTerminal, projectId]);

  const explorerContent = (
    <div style={explorerShellStyle}>
      <CodeExplorerToolbar placement="top" onOpenFile={handleExplorerOpenFile} />
      <CodeExplorer workspaceVersion={workspaceChange?.version ?? 0} changedPaths={workspaceChange?.changedPaths} onFileOpened={activateFiles} />
    </div>
  );

  const auxiliaryContent =
    auxiliaryView === 'terminal' ? <ReviewTerminalPanel active onRequestCreateTerminal={handleNewTerminal} /> : null;

  return (
    <>
      <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex' }}>
        <CodeEditorArea
          workspaceChange={workspaceChange}
          auxiliaryActive={auxiliaryView === 'terminal'}
          auxiliaryContent={auxiliaryContent}
          onEditorTabActivate={activateFiles}
          permanentExplorerTab
          explorerContent={explorerContent}
          separateTerminalTabs
          onTerminalShortcut={() => void handleNewTerminal()}
        />
      </div>
      <div style={panelBarStyle} role="group" aria-label="Visualização do painel lateral">
        <ReviewPanelViewToggle
          view={auxiliaryView}
          onViewChange={setAuxiliaryView}
          showChangesOption={false}
          onTerminalClick={() => void handleNewTerminal()}
        />
      </div>
    </>
  );
}

export function WorkspaceFilesPanel({ projectId, localFolderPath }: { projectId: string; localFolderPath: string }) {
  return (
    <ProjectProvider overrideProjectRoot={localFolderPath} workspaceBoundaryRoot={localFolderPath} projectScopeId={projectId}>
      <EditorProvider projectId={`${projectId}:workspace-files`}>
        <EditorTerminalSessionLifetimeOwner />
        <aside
          style={{
            flex: 1,
            width: '100%',
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
            background: 'var(--lk-bg-2)',
          }}
          aria-label="Arquivos do workspace"
        >
          <WorkspaceFilesPanelContent />
        </aside>
      </EditorProvider>
    </ProjectProvider>
  );
}

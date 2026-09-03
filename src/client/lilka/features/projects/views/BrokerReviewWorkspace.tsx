import { type CSSProperties, useCallback, useEffect, useRef, useState } from 'react';
import { ChangesPanel } from '@/client/lilka/features/chat/components/ChangesPanel/ChangesPanel';
import { CodeExplorerToolbar } from '@/client/lilka/features/code/components/molecules/CodeExplorerToolbar';
import { CodeEditorArea, type CodeWorkspaceChange } from '@/client/lilka/features/code/components/organisms/CodeEditorArea';
import { CodeExplorer } from '@/client/lilka/features/code/components/organisms/CodeExplorer';
import { EditorTerminalSessionLifetimeOwner } from '@/client/lilka/features/code/components/TerminalSessionLifetimeOwner';
import { EditorProvider, useEditor } from '@/client/lilka/features/code/contexts/EditorContext';
import { ProjectProvider, useProject } from '@/client/lilka/features/code/contexts/ProjectContext';
import { trpc, trpcClient } from '@/client/lilka/service';
import type { FileChangeEntry } from '@/server/lilka/worktrees/domain/file-change.types';
import type { WorkspaceSelection } from '@/server/lilka/worktrees/domain/workspace-selection';
import type { ReviewAuxiliaryView } from './ReviewPanelViewToggle';
import { ReviewTerminalPanel } from './ReviewTerminalPanel';
import { resolveReviewFilePath } from './reviewWorkspacePaths';

export interface BrokerReviewWorkspaceProps {
  active: boolean;
  projectId: string;
  sessionKey: string;
  rootPath: string;
  selection: WorkspaceSelection;
  changes: FileChangeEntry[];
  isLoading: boolean;
  error: Error | null;
  auxiliaryView: ReviewAuxiliaryView;
  onAuxiliaryViewChange: (view: ReviewAuxiliaryView) => void;
  onSendLineComment: (comment: { filePath: string; line: number; content: string; comment: string }) => void;
  onRefreshChanges: () => void;
  onRegisterOpenTerminal?: (handler: (() => void) | null) => void;
}

export function BrokerReviewWorkspace(props: BrokerReviewWorkspaceProps) {
  return (
    <ProjectProvider overrideProjectRoot={props.rootPath} workspaceBoundaryRoot={props.rootPath} projectScopeId={props.projectId}>
      <EditorProvider projectId={`${props.projectId}:review:${props.sessionKey}`}>
        <EditorTerminalSessionLifetimeOwner />
        <BrokerReviewWorkspaceContent {...props} />
      </EditorProvider>
    </ProjectProvider>
  );
}

function BrokerReviewWorkspaceContent({
  active,
  rootPath,
  selection,
  changes,
  isLoading,
  error,
  auxiliaryView,
  onAuxiliaryViewChange,
  onSendLineComment,
  onRefreshChanges,
  onRegisterOpenTerminal,
}: BrokerReviewWorkspaceProps) {
  const { openFile, openTerminal } = useEditor();
  const { projectId, projectRoot, projectRootStatus, workspaceBoundaryRoot } = useProject();
  const [workspaceChange, setWorkspaceChange] = useState<CodeWorkspaceChange | null>(null);
  const terminalCounter = useRef(0);

  trpc.filesystemWatcherRouter.subscribeFolderChanges.useSubscription(
    { path: projectRoot, recursive: false, projectRoot: workspaceBoundaryRoot },
    {
      enabled: active && projectRootStatus === 'ready',
      onData: (event: unknown) => {
        const changedPaths = (event as { changedPaths?: unknown } | null)?.changedPaths;
        const paths = Array.isArray(changedPaths) ? changedPaths.filter((path): path is string => typeof path === 'string') : [];
        setWorkspaceChange((current) => ({ version: (current?.version ?? 0) + 1, changedPaths: paths }));
      },
    },
  );

  const activateFiles = useCallback(() => onAuxiliaryViewChange('files'), [onAuxiliaryViewChange]);

  const handleExplorerOpenFile = useCallback(
    (path: string) => {
      openFile(path);
      activateFiles();
    },
    [activateFiles, openFile],
  );

  const handleOpenChange = useCallback(
    (entry: FileChangeEntry) => {
      if (entry.status === 'deleted') return;
      const path = resolveReviewFilePath(rootPath, entry.path);
      if (!path) {
        window.alert('O caminho deste arquivo não pertence à worktree revisada.');
        return;
      }
      openFile(path);
      activateFiles();
    },
    [activateFiles, openFile, rootPath],
  );

  const handleNewTerminal = useCallback(async () => {
    if (!projectId) return;
    try {
      const session = await trpcClient.terminalRouter.createSession.mutate({ cols: 80, rows: 24, projectId, selection });
      terminalCounter.current += 1;
      openTerminal(session.id, `Terminal ${terminalCounter.current}`);
      onAuxiliaryViewChange('terminal');
    } catch (terminalError) {
      console.warn('[work-review] failed to create terminal:', terminalError instanceof Error ? terminalError.message : String(terminalError));
      window.alert('Não foi possível abrir o terminal desta worktree.');
    }
  }, [onAuxiliaryViewChange, openTerminal, projectId, selection]);

  useEffect(() => {
    if (!active) {
      onRegisterOpenTerminal?.(null);
      return;
    }
    onRegisterOpenTerminal?.(() => {
      void handleNewTerminal();
    });
    return () => onRegisterOpenTerminal?.(null);
  }, [active, handleNewTerminal, onRegisterOpenTerminal]);

  const explorerContent = (
    <div style={explorerShellStyle}>
      <CodeExplorerToolbar placement="top" onOpenFile={handleExplorerOpenFile} />
      <CodeExplorer workspaceVersion={workspaceChange?.version ?? 0} changedPaths={workspaceChange?.changedPaths} onFileOpened={activateFiles} />
    </div>
  );

  const auxiliaryContent =
    auxiliaryView === 'changes' ? (
      <ChangesPanel
        changes={changes}
        isLoading={isLoading}
        error={error}
        emptyTitle="Worktree limpo"
        emptyDescription="Não há alterações staged, unstaged ou untracked neste worktree."
        showHeader={false}
        showRepositoryGroups={false}
        onSendLineComment={onSendLineComment}
        onOpenFile={handleOpenChange}
      />
    ) : auxiliaryView === 'terminal' ? (
      <ReviewTerminalPanel active={active} onRequestCreateTerminal={handleNewTerminal} />
    ) : null;

  return (
    <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: active ? 'flex' : 'none' }}>
      <CodeEditorArea
        workspaceChange={workspaceChange}
        auxiliaryActive={auxiliaryView === 'changes' || auxiliaryView === 'terminal'}
        auxiliaryContent={auxiliaryContent}
        onEditorTabActivate={activateFiles}
        terminalSelection={selection}
        onFileSaved={onRefreshChanges}
        permanentExplorerTab
        explorerContent={explorerContent}
        separateTerminalTabs
        onTerminalShortcut={() => void handleNewTerminal()}
      />
    </div>
  );
}

const explorerShellStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--lk-bg-2)',
};

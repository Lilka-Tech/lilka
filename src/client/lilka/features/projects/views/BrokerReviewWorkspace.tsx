import { type CSSProperties, useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '@/client/lilka/components/atoms/Icon';
import { ChangesPanel } from '@/client/lilka/features/chat/components/ChangesPanel/ChangesPanel';
import { CodeEditorArea, type CodeWorkspaceChange } from '@/client/lilka/features/code/components/organisms/CodeEditorArea';
import { CodeExplorer } from '@/client/lilka/features/code/components/organisms/CodeExplorer';
import { EditorTerminalSessionLifetimeOwner } from '@/client/lilka/features/code/components/TerminalSessionLifetimeOwner';
import { EditorProvider, useEditor } from '@/client/lilka/features/code/contexts/EditorContext';
import { ProjectProvider, useProject } from '@/client/lilka/features/code/contexts/ProjectContext';
import { trpc, trpcClient } from '@/client/lilka/service';
import type { FileChangeEntry } from '@/server/lilka/worktrees/domain/file-change.types';
import type { WorkspaceSelection } from '@/server/lilka/worktrees/domain/workspace-selection';
import { resolveReviewFilePath } from './reviewWorkspacePaths';

type AuxiliaryView = 'changes' | 'files' | null;

export interface BrokerReviewWorkspaceProps {
  active: boolean;
  projectId: string;
  sessionKey: string;
  rootPath: string;
  selection: WorkspaceSelection;
  changes: FileChangeEntry[];
  isLoading: boolean;
  error: Error | null;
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
  onSendLineComment,
  onRefreshChanges,
  onRegisterOpenTerminal,
}: BrokerReviewWorkspaceProps) {
  const { openFile, openTerminal } = useEditor();
  const { projectId, projectRoot, projectRootStatus, workspaceBoundaryRoot } = useProject();
  const [auxiliaryView, setAuxiliaryView] = useState<AuxiliaryView>('changes');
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

  const activateEditor = useCallback(() => setAuxiliaryView(null), []);
  const handleOpenChange = useCallback(
    (entry: FileChangeEntry) => {
      if (entry.status === 'deleted') return;
      const path = resolveReviewFilePath(rootPath, entry.path);
      if (!path) {
        window.alert('O caminho deste arquivo não pertence à worktree revisada.');
        return;
      }
      openFile(path);
      activateEditor();
    },
    [activateEditor, openFile, rootPath],
  );

  const handleNewTerminal = useCallback(async () => {
    if (!projectId) return;
    try {
      const session = await trpcClient.terminalRouter.createSession.mutate({ cols: 80, rows: 24, projectId, selection });
      terminalCounter.current += 1;
      openTerminal(session.id, `Terminal ${terminalCounter.current}`);
      activateEditor();
    } catch (terminalError) {
      console.warn('[broker-review] failed to create terminal:', terminalError instanceof Error ? terminalError.message : String(terminalError));
      window.alert('Não foi possível abrir o terminal desta worktree.');
    }
  }, [activateEditor, openTerminal, projectId, selection]);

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
    ) : (
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', background: 'var(--lk-bg-2)' }}>
        <CodeExplorer workspaceVersion={workspaceChange?.version ?? 0} changedPaths={workspaceChange?.changedPaths} onFileOpened={activateEditor} />
      </div>
    );

  return (
    <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: active ? 'flex' : 'none' }}>
      <CodeEditorArea
        workspaceChange={workspaceChange}
        auxiliaryActive={auxiliaryView !== null}
        auxiliaryContent={auxiliaryContent}
        onEditorTabActivate={activateEditor}
        terminalSelection={selection}
        onFileSaved={onRefreshChanges}
        auxiliaryTabs={
          <ReviewPanelViewToggle
            view={auxiliaryView}
            onViewChange={(view) => setAuxiliaryView(view)}
          />
        }
      />
    </div>
  );
}

function ReviewPanelViewToggle({
  view,
  onViewChange,
}: {
  view: AuxiliaryView;
  onViewChange: (view: 'changes' | 'files') => void;
}) {
  return (
    <div style={viewToggleWrapStyle} role="toolbar" aria-label="Visualização do painel lateral">
      <div style={modeToggleStyle}>
        <button
          type="button"
          className="lk-btn lk-ghost"
          style={modeButtonStyle(view === 'changes')}
          onClick={() => onViewChange('changes')}
          aria-pressed={view === 'changes'}
          aria-label="Alterações"
          title="Alterações"
        >
          <Icon name="Git" size="sm" />
        </button>
        <button
          type="button"
          className="lk-btn lk-ghost"
          style={modeButtonStyle(view === 'files')}
          onClick={() => onViewChange('files')}
          aria-pressed={view === 'files'}
          aria-label="Arquivos"
          title="Arquivos"
        >
          <Icon name="Folder" size="sm" />
        </button>
      </div>
    </div>
  );
}

const viewToggleWrapStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  padding: '0 8px',
  height: 34,
  boxSizing: 'border-box',
  borderRight: '1px solid var(--lk-border)',
  flexShrink: 0,
};

const modeToggleStyle: CSSProperties = {
  display: 'inline-flex',
  border: '1px solid var(--lk-border)',
  borderRadius: 3,
  overflow: 'hidden',
  flexShrink: 0,
};

function modeButtonStyle(active: boolean): CSSProperties {
  return {
    width: 28,
    height: 22,
    minWidth: 28,
    minHeight: 22,
    padding: 0,
    border: 'none',
    boxShadow: 'none',
    borderRadius: 0,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: active ? 'var(--lk-accent-soft)' : 'transparent',
    color: active ? 'var(--lk-accent)' : 'var(--lk-fg-3)',
    cursor: 'pointer',
  };
}

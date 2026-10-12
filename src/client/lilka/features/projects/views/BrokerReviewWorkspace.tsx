import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChangesPanel } from '@/client/lilka/features/chat/components/ChangesPanel/ChangesPanel';
import { registerSideChatPanelActivator } from '@/client/lilka/features/chat/sideChatTargets';
import { useConversationSubagents } from '@/client/lilka/features/chat/subagentTargets';
import { CodeExplorerToolbarControls } from '@/client/lilka/features/code/components/molecules/CodeExplorerToolbar';
import { CodeEditorArea, type CodeWorkspaceChange, EXPLORER_TAB_KEY } from '@/client/lilka/features/code/components/organisms/CodeEditorArea';
import { CodeExplorer } from '@/client/lilka/features/code/components/organisms/CodeExplorer';
import { EditorTerminalSessionLifetimeOwner } from '@/client/lilka/features/code/components/TerminalSessionLifetimeOwner';
import { EditorProvider, useEditor } from '@/client/lilka/features/code/contexts/EditorContext';
import { ProjectProvider, useProject } from '@/client/lilka/features/code/contexts/ProjectContext';
import { type ListedRepository, resolveCodeExplorerRoot } from '@/client/lilka/features/code/utils/resolveTerminalWorktreePath';
import { resolveWorkSurfaceFromFocus } from '@/client/lilka/features/projects/hooks/useWorkCtrlTShortcut';
import { t as uiText } from '@/client/lilka/i18n';
import { WORK_NEW_BLANK_EDITOR_EVENT, WORK_NEW_TERMINAL_EVENT } from '@/client/lilka/lib/events';
import { trpc, trpcClient } from '@/client/lilka/service';
import type { FileChangeEntry } from '@/server/lilka/worktrees/domain/file-change.types';
import type { WorkspaceSelection } from '@/server/lilka/worktrees/domain/workspace-selection';
import { WorkBrowserPanel } from './browser/WorkBrowserPanel';
import type { ReviewAuxiliaryView } from './ReviewPanelViewToggle';
import { ReviewTerminalPanel } from './ReviewTerminalPanel';
import { resolveReviewFilePath } from './reviewWorkspacePaths';
import { SideChatsPanel } from './SideChatsPanel';
import { SubagentDialoguePanel } from './SubagentDialoguePanel';

export interface BrokerReviewWorkspaceProps {
  active: boolean;
  projectId: string;
  sessionKey: string;
  /** Configured project container folder (localFolderPath). */
  projectFolderPath: string;
  /** Active checkout being reviewed; used for diffs/terminals, not explorer root. */
  rootPath: string;
  repositoryPath: string;
  repositories?: ListedRepository[];
  selection: WorkspaceSelection;
  changes: FileChangeEntry[];
  branchComparison?: boolean;
  isLoading: boolean;
  error: Error | null;
  auxiliaryView: ReviewAuxiliaryView;
  onAuxiliaryViewChange: (view: ReviewAuxiliaryView) => void;
  /** Active conversation whose side chats run in parallel; null disables the side-chats view. */
  parentConversationId?: string | null;
  /** Agent inherited by side chats (the parent conversation's agent). */
  parentAgentId?: string | null;
  onSendLineComment: (comment: { id: string; filePath: string; line: number; content: string; comment: string }) => void;
  onRefreshChanges: () => void;
  onRegisterNavigateToFilesRoot?: (handler: (() => void) | null) => void;
}

export function BrokerReviewWorkspace(props: BrokerReviewWorkspaceProps) {
  const explorerRoot = useMemo(
    () =>
      (props.rootPath !== props.repositoryPath
        ? props.rootPath
        : resolveCodeExplorerRoot({
            projectFolderPath: props.projectFolderPath,
            projectRoot: props.projectFolderPath,
            preferredWorktreePath: props.projectFolderPath,
            repositories: props.repositories,
          })) ?? props.projectFolderPath,
    [props.projectFolderPath, props.repositories, props.rootPath, props.repositoryPath],
  );

  return (
    <ProjectProvider
      overrideProjectRoot={explorerRoot}
      workspaceBoundaryRoot={props.rootPath !== props.repositoryPath ? props.rootPath : props.projectFolderPath}
      projectScopeId={props.projectId}
    >
      <EditorProvider projectId={`${props.projectId}:review:${props.sessionKey}`}>
        <EditorTerminalSessionLifetimeOwner />
        <BrokerReviewWorkspaceContent {...props} />
      </EditorProvider>
    </ProjectProvider>
  );
}

function BrokerReviewWorkspaceContent({
  active,
  projectId,
  rootPath,
  repositoryPath,
  selection,
  changes,
  branchComparison = false,
  isLoading,
  error,
  auxiliaryView,
  onAuxiliaryViewChange,
  parentConversationId,
  parentAgentId,
  onSendLineComment,
  onRefreshChanges,
  onRegisterNavigateToFilesRoot,
}: BrokerReviewWorkspaceProps) {
  const { openFile, openTerminal, setActiveTab, closeAllTerminals, openScratchDocument } = useEditor();
  const { projectId: editorProjectId, projectRoot, projectRootStatus, workspaceBoundaryRoot } = useProject();
  const subagents = useConversationSubagents(parentConversationId ?? null);
  const [workspaceChange, setWorkspaceChange] = useState<CodeWorkspaceChange | null>(null);
  const [explorerResetKey, setExplorerResetKey] = useState(0);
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

  useEffect(() => {
    registerSideChatPanelActivator((parentId) => {
      if (parentConversationId === parentId) onAuxiliaryViewChange('sidechats');
    });
    return () => registerSideChatPanelActivator(null);
  }, [onAuxiliaryViewChange, parentConversationId]);

  const navigateToFilesRoot = useCallback(() => {
    onAuxiliaryViewChange('files');
    setActiveTab(EXPLORER_TAB_KEY);
    setExplorerResetKey((current) => current + 1);
  }, [onAuxiliaryViewChange, setActiveTab]);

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
        window.alert(uiText('projects.this.file.path.is.outside.the.worktree.under.review.ad3347'));
        return;
      }
      openFile(path);
      activateFiles();
    },
    [activateFiles, openFile, rootPath],
  );

  const handleNewTerminal = useCallback(async () => {
    if (!editorProjectId) return;
    try {
      const session = await trpcClient.terminalRouter.createSession.mutate({
        cols: 80,
        rows: 24,
        projectId: editorProjectId,
        worktreePath: rootPath,
        repositoryPath,
      });
      terminalCounter.current += 1;
      openTerminal(session.id, `Terminal ${terminalCounter.current}`, { activate: false });
      onAuxiliaryViewChange('terminal');
    } catch (terminalError) {
      const message = terminalError instanceof Error ? terminalError.message : String(terminalError);
      console.warn('[work-review] failed to create terminal:', message);
      const quotaExceeded = message.includes('quota exceeded') || message.includes('TOO_MANY_REQUESTS');
      window.alert(
        quotaExceeded
          ? uiText('components.active.terminal.limit.reached.close.older.terminals.or.switch.e17a2f')
          : uiText('projects.could.not.open.this.worktree.s.terminal.cda146'),
      );
    }
  }, [editorProjectId, onAuxiliaryViewChange, openTerminal, repositoryPath, rootPath]);

  useEffect(() => {
    const onNewTerminal = () => {
      if (!active || resolveWorkSurfaceFromFocus() !== 'terminal') return;
      void handleNewTerminal();
    };
    const onNewBlankEditor = () => {
      if (!active || resolveWorkSurfaceFromFocus() !== 'files') return;
      if (auxiliaryView === 'terminal') return;
      openScratchDocument(uiText('chat.untitled.224273'), '', 'plaintext');
      onAuxiliaryViewChange('files');
    };
    window.addEventListener(WORK_NEW_TERMINAL_EVENT, onNewTerminal);
    window.addEventListener(WORK_NEW_BLANK_EDITOR_EVENT, onNewBlankEditor);
    return () => {
      window.removeEventListener(WORK_NEW_TERMINAL_EVENT, onNewTerminal);
      window.removeEventListener(WORK_NEW_BLANK_EDITOR_EVENT, onNewBlankEditor);
    };
  }, [active, auxiliaryView, handleNewTerminal, onAuxiliaryViewChange, openScratchDocument]);

  useEffect(() => {
    if (active) return;
    const sessionIds = closeAllTerminals();
    for (const sessionId of sessionIds) {
      void trpcClient.terminalRouter.destroySession.mutate({ sessionId }).catch(() => undefined);
    }
  }, [active, closeAllTerminals]);

  useEffect(() => {
    if (!active) {
      onRegisterNavigateToFilesRoot?.(null);
      return;
    }
    onRegisterNavigateToFilesRoot?.(() => {
      navigateToFilesRoot();
    });
    return () => {
      onRegisterNavigateToFilesRoot?.(null);
    };
  }, [active, navigateToFilesRoot, onRegisterNavigateToFilesRoot]);

  const explorerContent = (
    <div style={explorerShellStyle}>
      <CodeExplorer
        workspaceVersion={workspaceChange?.version ?? 0}
        changedPaths={workspaceChange?.changedPaths}
        onFileOpened={activateFiles}
        explorerResetKey={explorerResetKey}
      />
      <div style={filesToolbarBarStyle} role="toolbar" aria-label={uiText('code.explorer.tools.fd0247')}>
        <CodeExplorerToolbarControls onOpenFile={handleExplorerOpenFile} compact />
      </div>
    </div>
  );

  const auxiliaryContent =
    auxiliaryView === 'changes' ? (
      <ChangesPanel
        changes={changes}
        isLoading={isLoading}
        error={error}
        emptyTitle={uiText(branchComparison ? 'projects.diff.branches' : 'components.clean.worktree.1fb3bb')}
        emptyDescription={uiText(branchComparison ? 'projects.diff.empty' : 'projects.there.are.no.staged.unstaged.or.untracked.changes.in.990750')}
        showHeader={false}
        showRepositoryGroups={false}
        parentConversationId={parentConversationId}
        onSendLineComment={onSendLineComment}
        onOpenFile={handleOpenChange}
      />
    ) : null;

  return (
    <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: active ? 'flex' : 'none', flexDirection: 'column' }}>
      <div
        style={{
          flex: 1,
          minHeight: 0,
          minWidth: 0,
          display:
            auxiliaryView === 'terminal' || auxiliaryView === 'sidechats' || auxiliaryView === 'subagents' || auxiliaryView === 'browser' ? 'none' : 'flex',
        }}
      >
        <CodeEditorArea
          workspaceChange={workspaceChange}
          auxiliaryActive={auxiliaryView === 'changes'}
          auxiliaryContent={auxiliaryContent}
          onEditorTabActivate={activateFiles}
          terminalSelection={selection}
          onFileSaved={onRefreshChanges}
          permanentExplorerTab
          hideExplorerTab
          explorerContent={explorerContent}
          separateTerminalTabs
          onTerminalShortcut={() => void handleNewTerminal()}
          dockTabsInTitleBar={active && auxiliaryView === 'files' ? 'files' : null}
        />
      </div>
      <div style={{ flex: 1, minHeight: 0, minWidth: 0, display: auxiliaryView === 'terminal' ? 'flex' : 'none' }}>
        <ReviewTerminalPanel visible={auxiliaryView === 'terminal'} workspaceActive={active} onRequestCreateTerminal={handleNewTerminal} />
      </div>
      {parentConversationId ? (
        <div style={{ flex: 1, minHeight: 0, minWidth: 0, display: auxiliaryView === 'sidechats' ? 'flex' : 'none' }}>
          <SideChatsPanel
              key={parentConversationId}
            parentConversationId={parentConversationId}
            parentAgentId={parentAgentId}
            workspaceCwd={rootPath}
            visible={active && auxiliaryView === 'sidechats'}
          />
        </div>
      ) : null}
      <div style={{ flex: 1, minHeight: 0, minWidth: 0, display: auxiliaryView === 'subagents' ? 'flex' : 'none' }}>
        <SubagentDialoguePanel subagents={subagents} visible={active && auxiliaryView === 'subagents'} />
      </div>
      <div style={{ flex: 1, minHeight: 0, minWidth: 0, display: auxiliaryView === 'browser' ? 'flex' : 'none' }}>
        <WorkBrowserPanel projectId={projectId} visible={active && auxiliaryView === 'browser'} />
      </div>
    </div>
  );
}

const explorerShellStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'transparent',
};

const filesToolbarBarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  minHeight: 36,
  padding: '4px 8px',
  borderTop: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-3)',
  WebkitBackdropFilter: 'blur(var(--lk-glass-blur)) saturate(var(--lk-glass-saturate))',
  backdropFilter: 'blur(var(--lk-glass-blur)) saturate(var(--lk-glass-saturate))',
  flexShrink: 0,
};

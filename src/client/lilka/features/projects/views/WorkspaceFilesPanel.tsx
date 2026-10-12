import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { registerSideChatPanelActivator } from '@/client/lilka/features/chat/sideChatTargets';
import { useConversationSubagents } from '@/client/lilka/features/chat/subagentTargets';
import { EditorTerminalSessionLifetimeOwner } from '@/client/lilka/features/code/components/TerminalSessionLifetimeOwner';
import { CodeExplorerToolbarControls } from '@/client/lilka/features/code/components/molecules/CodeExplorerToolbar';
import { CodeEditorArea, type CodeWorkspaceChange, EXPLORER_TAB_KEY } from '@/client/lilka/features/code/components/organisms/CodeEditorArea';
import { CodeExplorer } from '@/client/lilka/features/code/components/organisms/CodeExplorer';
import { EditorProvider, useEditor } from '@/client/lilka/features/code/contexts/EditorContext';
import { ProjectProvider, useProject } from '@/client/lilka/features/code/contexts/ProjectContext';
import { resolveCodeExplorerRoot } from '@/client/lilka/features/code/utils/resolveTerminalWorktreePath';
import { resolveWorkSurfaceFromFocus } from '@/client/lilka/features/projects/hooks/useWorkCtrlTShortcut';
import { t as uiText } from '@/client/lilka/i18n';
import { WORK_NEW_BLANK_EDITOR_EVENT, WORK_NEW_TERMINAL_EVENT } from '@/client/lilka/lib/events';
import { trpc, trpcClient } from '@/client/lilka/service';
import type { UUID } from '@/server/shared/types/uuid';
import { AgencyTasksPanel } from './AgencyTasksPanel';
import { type ReviewAuxiliaryView, ReviewPanelViewToggle } from './ReviewPanelViewToggle';
import { ReviewTerminalPanel } from './ReviewTerminalPanel';
import { SideChatsPanel } from './SideChatsPanel';
import { SubagentDialoguePanel } from './SubagentDialoguePanel';
import { WorkBrowserPanel } from './browser/WorkBrowserPanel';
import { useWorkAuxiliaryNavigation } from './workAuxiliaryNavigation';

const explorerShellStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'transparent',
};

function WorkspaceFilesPanelContent({ showChangesOption }: { showChangesOption: boolean }) {
  const { projectRoot, projectRootStatus, workspaceBoundaryRoot, projectId } = useProject();
  const { openFile, openTerminal, setActiveTab, openScratchDocument } = useEditor();
  const [searchParams] = useSearchParams();
  const activeConversationId = searchParams.get('conversation');
  const subagents = useConversationSubagents(activeConversationId);
  const [workspaceChange, setWorkspaceChange] = useState<CodeWorkspaceChange | null>(null);
  const [auxiliaryView, setAuxiliaryView] = useState<ReviewAuxiliaryView>('files');
  useWorkAuxiliaryNavigation(setAuxiliaryView);
  useEffect(() => {
    if (searchParams.get('view') === 'agencies' || searchParams.has('task')) setAuxiliaryView('tasks');
  }, [searchParams]);
  useEffect(() => {
    if (!showChangesOption && auxiliaryView === 'changes') setAuxiliaryView('files');
  }, [showChangesOption, auxiliaryView]);
  // Side chats require a parent conversation; leaving the sidechats view when
  // there is no active conversation avoids an orphaned, empty panel.
  useEffect(() => {
    if (!activeConversationId && auxiliaryView === 'sidechats') setAuxiliaryView('files');
  }, [activeConversationId, auxiliaryView]);
  useEffect(() => {
    registerSideChatPanelActivator((parentId) => {
      if (activeConversationId === parentId) setAuxiliaryView('sidechats');
    });
    return () => registerSideChatPanelActivator(null);
  }, [activeConversationId]);

  const parentConversationQuery = trpc.conversationRouter.queryConversationById.useQuery(
    { id: (activeConversationId ?? '') as UUID },
    { enabled: Boolean(activeConversationId) },
  );
  const parentAgentId = useMemo(() => {
    const targetId = (parentConversationQuery.data as { targetId?: unknown } | undefined)?.targetId;
    return typeof targetId === 'string' ? targetId : null;
  }, [parentConversationQuery.data]);
  const [explorerResetKey, setExplorerResetKey] = useState(0);
  const terminalCounter = useRef(0);
  const worktrees = trpc.worktreeRouter.listProjectWorktrees.useQuery({ projectId: projectId ?? '' }, { enabled: Boolean(projectId) });
  const terminalWorktreePath = useMemo(
    () =>
      resolveCodeExplorerRoot({
        preferredWorktreePath: projectRoot,
        projectRoot,
        projectFolderPath: workspaceBoundaryRoot ?? projectRoot,
        repositories: worktrees.data?.repositories,
      }),
    [projectRoot, workspaceBoundaryRoot, worktrees.data?.repositories],
  );

  trpc.filesystemWatcherRouter.subscribeFolderChanges.useSubscription(
    { path: projectRoot, recursive: false, projectRoot: workspaceBoundaryRoot },
    {
      enabled: projectRootStatus === 'ready',
      onData: (event: unknown) => {
        const changedPaths = (event as { changedPaths?: unknown } | null)?.changedPaths;
        const paths = Array.isArray(changedPaths) ? changedPaths.filter((path): path is string => typeof path === 'string') : [];
        setWorkspaceChange((current) => ({
          version: (current?.version ?? 0) + 1,
          changedPaths: paths,
        }));
      },
    },
  );

  const activateFiles = useCallback(() => setAuxiliaryView('files'), []);

  const navigateToFilesRoot = useCallback(() => {
    setAuxiliaryView('files');
    setActiveTab(EXPLORER_TAB_KEY);
    setExplorerResetKey((current) => current + 1);
  }, [setActiveTab]);

  const handleExplorerOpenFile = useCallback(
    (path: string) => {
      openFile(path);
      activateFiles();
    },
    [activateFiles, openFile],
  );

  const handleNewTerminal = useCallback(async () => {
    if (!projectId || !terminalWorktreePath) return;
    try {
      const session = await trpcClient.terminalRouter.createSession.mutate({
        cols: 80,
        rows: 24,
        projectId,
        worktreePath: terminalWorktreePath,
      });
      terminalCounter.current += 1;
      openTerminal(session.id, `Terminal ${terminalCounter.current}`, {
        activate: false,
      });
      setAuxiliaryView('terminal');
    } catch (terminalError) {
      console.warn('[workspace-files] failed to create terminal:', terminalError instanceof Error ? terminalError.message : String(terminalError));
      window.alert(uiText('projects.could.not.open.this.workspace.s.terminal.3ba885'));
    }
  }, [openTerminal, projectId, terminalWorktreePath]);

  useEffect(() => {
    const onNewTerminal = () => {
      if (resolveWorkSurfaceFromFocus() !== 'terminal') return;
      void handleNewTerminal();
    };
    const onNewBlankEditor = () => {
      if (resolveWorkSurfaceFromFocus() !== 'files') return;
      if (auxiliaryView === 'terminal') return;
      openScratchDocument(uiText('chat.untitled.224273'), '', 'plaintext');
      setAuxiliaryView('files');
    };
    window.addEventListener(WORK_NEW_TERMINAL_EVENT, onNewTerminal);
    window.addEventListener(WORK_NEW_BLANK_EDITOR_EVENT, onNewBlankEditor);
    return () => {
      window.removeEventListener(WORK_NEW_TERMINAL_EVENT, onNewTerminal);
      window.removeEventListener(WORK_NEW_BLANK_EDITOR_EVENT, onNewBlankEditor);
    };
  }, [auxiliaryView, handleNewTerminal, openScratchDocument]);

  const explorerContent = (
    <div style={explorerShellStyle}>
      {projectRootStatus === 'unconfigured' ? <p role="status" style={{ padding: 16 }}>{uiText('projects.configure.the.local.folder.in.the.project.s.harness.ab989a')}</p> : <CodeExplorer
        workspaceVersion={workspaceChange?.version ?? 0}
        changedPaths={workspaceChange?.changedPaths}
        onFileOpened={activateFiles}
        explorerResetKey={explorerResetKey}
      />}
      <div style={filesToolbarBarStyle} role="toolbar" aria-label={uiText('code.explorer.tools.fd0247')}>
        <CodeExplorerToolbarControls onOpenFile={handleExplorerOpenFile} compact />
      </div>
    </div>
  );

  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: this is a navigation toolbar container, not a form fieldset. */}
      <div className="lk-worktree-bar-band" role="group" aria-label={uiText('projects.side.panel.view.f35076')}>
        <ReviewPanelViewToggle
          view={auxiliaryView}
          onViewChange={setAuxiliaryView}
          showChangesOption={showChangesOption}
          showSideChatsOption={Boolean(activeConversationId)}
          onSideChatsClick={() => setAuxiliaryView('sidechats')}
          onNavigateToFilesRoot={navigateToFilesRoot}
          expandToFill
        />
      </div>
      <div
        style={{
          flex: 1,
          minWidth: 0,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {auxiliaryView === 'tasks' ? <AgencyTasksPanel /> : null}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            minWidth: 0,
            display: auxiliaryView === 'files' ? 'flex' : 'none',
          }}
        >
          <CodeEditorArea
            workspaceChange={workspaceChange}
            auxiliaryActive={false}
            auxiliaryContent={null}
            onEditorTabActivate={activateFiles}
            permanentExplorerTab
            hideExplorerTab
            explorerContent={explorerContent}
            separateTerminalTabs
            onTerminalShortcut={() => void handleNewTerminal()}
            dockTabsInTitleBar={auxiliaryView === 'files' ? 'files' : null}
          />
        </div>
        <div
          style={{
            flex: 1,
            minHeight: 0,
            minWidth: 0,
            display: auxiliaryView === 'terminal' ? 'flex' : 'none',
          }}
        >
          <ReviewTerminalPanel visible={auxiliaryView === 'terminal'} onRequestCreateTerminal={handleNewTerminal} />
        </div>
        {activeConversationId ? (
          <div
            style={{
              flex: 1,
              minHeight: 0,
              minWidth: 0,
              display: auxiliaryView === 'sidechats' ? 'flex' : 'none',
            }}
          >
            <SideChatsPanel
              key={activeConversationId}
              parentConversationId={activeConversationId}
              parentAgentId={parentAgentId}
              workspaceCwd={projectRoot}
              visible={auxiliaryView === 'sidechats'}
            />
          </div>
        ) : null}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            minWidth: 0,
            display: auxiliaryView === 'subagents' ? 'flex' : 'none',
          }}
        >
          <SubagentDialoguePanel subagents={subagents} visible={auxiliaryView === 'subagents'} />
        </div>
        <div
          style={{
            flex: 1,
            minHeight: 0,
            minWidth: 0,
            display: auxiliaryView === 'browser' ? 'flex' : 'none',
          }}
        >
          <WorkBrowserPanel projectId={projectId ?? ''} visible={auxiliaryView === 'browser'} />
        </div>
      </div>
    </>
  );
}

const filesToolbarBarStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  minHeight: 38,
  padding: '4px 8px',
  borderTop: '1px solid var(--lk-border)',
  background: 'var(--lk-bg-3)',
  WebkitBackdropFilter: 'blur(var(--lk-glass-blur)) saturate(var(--lk-glass-saturate))',
  backdropFilter: 'blur(var(--lk-glass-blur)) saturate(var(--lk-glass-saturate))',
  flexShrink: 0,
};

export function WorkspaceFilesPanel({
  projectId,
  localFolderPath,
  showChangesOption = false,
}: {
  projectId: string;
  localFolderPath: string;
  showChangesOption?: boolean;
}) {
  const worktrees = trpc.worktreeRouter.listProjectWorktrees.useQuery({ projectId }, { enabled: Boolean(projectId) });
  const explorerRoot = useMemo(
    () =>
      resolveCodeExplorerRoot({
        projectFolderPath: localFolderPath,
        projectRoot: localFolderPath,
        preferredWorktreePath: localFolderPath,
        repositories: worktrees.data?.repositories,
      }) ?? localFolderPath,
    [localFolderPath, worktrees.data?.repositories],
  );

  return (
    <ProjectProvider overrideProjectRoot={explorerRoot} workspaceBoundaryRoot={localFolderPath} projectScopeId={projectId}>
      <EditorProvider projectId={`${projectId}:workspace-files`}>
        <EditorTerminalSessionLifetimeOwner />
        <aside
          className="lk-work-side-panel-surface"
          style={{
            flex: 1,
            width: '100%',
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
            background: 'transparent',
          }}
          aria-label={uiText('projects.workspace.files.705374')}
        >
          <WorkspaceFilesPanelContent showChangesOption={showChangesOption} />
        </aside>
      </EditorProvider>
    </ProjectProvider>
  );
}

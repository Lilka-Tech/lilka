import { type CSSProperties, lazy, type ReactNode, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { RetainedLazySurface } from '@/client/lilka/components/molecules/RetainedLazySurface';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import { ChangesPanel } from '@/client/lilka/features/chat/components/ChangesPanel/ChangesPanel';
import { registerSideChatPanelActivator } from '@/client/lilka/features/chat/sideChatTargets';
import { CodeExplorerToolbarControls } from '@/client/lilka/features/code/components/molecules/CodeExplorerToolbar';
import { type CodeWorkspaceChange, EXPLORER_TAB_KEY } from '@/client/lilka/features/code/components/organisms/CodeEditorArea/editor-surface-contract';
import { CodeExplorer } from '@/client/lilka/features/code/components/organisms/CodeExplorer';
import { EditorTerminalSessionLifetimeOwner } from '@/client/lilka/features/code/components/TerminalSessionLifetimeOwner';
import { EditorProvider, useEditor } from '@/client/lilka/features/code/contexts/EditorContext';
import { ProjectProvider, useProject } from '@/client/lilka/features/code/contexts/ProjectContext';
import { resolveCodeExplorerRoot } from '@/client/lilka/features/code/utils/resolveTerminalWorktreePath';
import { resolveWorkSurfaceFromFocus } from '@/client/lilka/features/projects/hooks/useWorkCtrlTShortcut';
import { t as uiText } from '@/client/lilka/i18n';
import { WORK_NEW_BLANK_EDITOR_EVENT, WORK_NEW_TERMINAL_EVENT } from '@/client/lilka/lib/events';
import { trpc, trpcClient } from '@/client/lilka/service';
import type { UUID } from '@/server/shared/types/uuid';
import { AgencyTasksPanel } from './AgencyTasksPanel';
import { useWorkBrowserAgentActivity } from './browser/useWorkBrowserAgentActivity';
import { WorkBrowserPanel } from './browser/WorkBrowserPanel';
import { type ReviewAuxiliaryView, ReviewPanelViewToggle } from './ReviewPanelViewToggle';
import { ReviewTerminalPanel } from './ReviewTerminalPanel';
import { resolveReviewFilePath } from './reviewWorkspacePaths';
import { SubagentsPanel } from './SubagentsPanel';
import { WorkPanelTopTabBar } from './WorkPanelTabBarPortal';
import { useWorkAuxiliaryNavigation } from './workAuxiliaryNavigation';
import { useWorkConversationIndexHost } from './workConversationIndexHostContext';
import { resolveWorkspaceFilesRoot } from './workspace-files-root';
import { toWorkspaceSelectionInput } from './workspace-selection-input';

const CodeEditorArea = lazy(() =>
  import('@/client/lilka/features/code/components/organisms/CodeEditorArea/CodeEditorArea.js').then((module) => ({ default: module.CodeEditorArea })),
);

const explorerShellStyle: CSSProperties = {
  flex: 1,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'transparent',
};

function WorkspaceFilesPanelContent({
  showChangesOption,
  showConversationsOption,
  showTasksOption,
  defaultAgencyId,
}: {
  showChangesOption: boolean;
  showConversationsOption: boolean;
  showTasksOption: boolean;
  defaultAgencyId?: string | null;
}) {
  const { projectRoot, projectRootStatus, workspaceBoundaryRoot, projectId } = useProject();
  const { openFile, openTerminal, setActiveTab, openScratchDocument } = useEditor();
  const conversationIndexHost = useWorkConversationIndexHost();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeConversationId = searchParams.get('conversation');
  const [workspaceChange, setWorkspaceChange] = useState<CodeWorkspaceChange | null>(null);
  const [auxiliaryView, setAuxiliaryView] = useState<ReviewAuxiliaryView>(showConversationsOption ? 'conversations' : 'files');
  const selectAuxiliaryView = useCallback(
    (view: ReviewAuxiliaryView) => {
      setAuxiliaryView(view);
      if (view === 'tasks') {
        if (searchParams.get('view') !== 'agencies' && !searchParams.has('task') && defaultAgencyId) {
          const next = new URLSearchParams(searchParams);
          next.set('view', 'agencies');
          next.set('agency', defaultAgencyId);
          next.delete('task');
          setSearchParams(next, { replace: true });
        }
        return;
      }
      if (searchParams.get('view') === 'agencies' || (view === 'conversations' && (searchParams.has('task') || searchParams.has('agency')))) {
        const next = new URLSearchParams(searchParams);
        next.delete('view');
        next.delete('agency');
        next.delete('task');
        setSearchParams(next, { replace: true });
      }
    },
    [defaultAgencyId, searchParams, setSearchParams],
  );
  useWorkAuxiliaryNavigation(selectAuxiliaryView);
  const showBrowserOnAgentActivity = useCallback(() => setAuxiliaryView('browser'), []);
  useWorkBrowserAgentActivity(projectId ?? undefined, showBrowserOnAgentActivity);
  useEffect(() => {
    if (searchParams.get('view') === 'agencies' || searchParams.has('task')) setAuxiliaryView('tasks');
  }, [searchParams]);
  useEffect(() => {
    if (!showChangesOption && auxiliaryView === 'changes') setAuxiliaryView('files');
  }, [showChangesOption, auxiliaryView]);
  // Subagents require a parent conversation; leaving the subagents view when
  // there is no active conversation avoids an orphaned, empty panel. But a freshly
  // requested side chat selects the parent and activates the panel in the same
  // tick, so the `conversation` param can lag one render — suppress the bounce
  // while an activation for a specific parent is pending.
  const pendingSubagentsParentRef = useRef<string | null>(null);
  useEffect(() => {
    if (activeConversationId && pendingSubagentsParentRef.current === activeConversationId) {
      pendingSubagentsParentRef.current = null;
    }
    if (!activeConversationId && auxiliaryView === 'subagents' && !pendingSubagentsParentRef.current) {
      if (searchParams.get('view') === 'agencies' || searchParams.has('task')) {
        setAuxiliaryView('tasks');
      } else {
        setAuxiliaryView(showConversationsOption ? 'conversations' : 'files');
      }
    }
  }, [activeConversationId, auxiliaryView, searchParams, showConversationsOption]);
  useEffect(() => {
    registerSideChatPanelActivator((parentId) => {
      // Explicit request to reveal the side-chats panel for `parentId`: remember it
      // so the bounce effect does not revert to files before the conversation param
      // catches up, then switch to the subagents view.
      pendingSubagentsParentRef.current = parentId;
      setAuxiliaryView('subagents');
    });
    return () => registerSideChatPanelActivator(null);
  }, []);

  const parentConversationQuery = trpc.conversationRouter.queryConversationById.useQuery(
    { id: (activeConversationId ?? '') as UUID },
    { enabled: Boolean(activeConversationId) },
  );
  const parentAgentId = useMemo(() => {
    const targetId = (parentConversationQuery.data as { targetId?: unknown } | undefined)?.targetId;
    return typeof targetId === 'string' ? targetId : null;
  }, [parentConversationQuery.data]);
  const [explorerResetKey, setExplorerResetKey] = useState(0);
  const [terminalResetKey, setTerminalResetKey] = useState(0);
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

  // Changes/diff selection: build a full workspace selection (one member per
  // repository) from the stored selection, falling back to each repository's main
  // worktree. `queryWorkspaceChanges` requires a member for every repository.
  const repositories = worktrees.data?.repositories ?? [];
  const changesSelection = useMemo(() => {
    if (!repositories.length) return null;
    const stored = worktrees.data?.selection?.members ?? [];
    const members = repositories
      .map((repository) => {
        const chosen =
          stored.find((member) => member.repositoryPath === repository.repositoryPath) ??
          repository.worktrees.find((worktree) => worktree.isMain) ??
          repository.worktrees[0];
        return chosen ? toWorkspaceSelectionInput(chosen) : null;
      })
      .filter((member): member is NonNullable<typeof member> => Boolean(member));
    return members.length === repositories.length ? { version: 1 as const, members } : null;
  }, [repositories, worktrees.data?.selection?.members]);
  const activeChangesRepository = useMemo(() => {
    const requested = searchParams.get('repository');
    return repositories.find((repository) => repository.repositoryPath === requested) ?? repositories[0] ?? null;
  }, [repositories, searchParams]);
  const changesQuery = trpc.worktreeRouter.queryWorkspaceChanges.useQuery(
    {
      projectId: projectId ?? '',
      selection: changesSelection ?? { version: 1, members: [] },
      repositoryPath: activeChangesRepository?.repositoryPath,
    },
    {
      enabled: showChangesOption && auxiliaryView === 'changes' && Boolean(projectId) && Boolean(changesSelection?.members.length && activeChangesRepository),
    },
  );
  const visibleChanges = useMemo(
    () =>
      (changesQuery.data?.changes ?? []).filter(
        (change) =>
          change.repositoryId === activeChangesRepository?.repositoryPath || change.repositoryRelativePath === activeChangesRepository?.repositoryRelativePath,
      ),
    [changesQuery.data?.changes, activeChangesRepository],
  );
  const changesWorktreePath = activeChangesRepository
    ? (changesSelection?.members.find((member) => member.repositoryPath === activeChangesRepository.repositoryPath)?.worktreePath ??
      activeChangesRepository.worktrees.find((worktree) => worktree.isMain)?.worktreePath ??
      activeChangesRepository.worktrees[0]?.worktreePath ??
      projectRoot)
    : projectRoot;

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
        if (auxiliaryView === 'changes') void changesQuery.refetch();
      },
    },
  );

  const activateFiles = useCallback(() => setAuxiliaryView('files'), []);

  const navigateToFilesRoot = useCallback(() => {
    setAuxiliaryView('files');
    setActiveTab(EXPLORER_TAB_KEY);
    setExplorerResetKey((current) => current + 1);
  }, [setActiveTab]);

  const navigateToTerminalRoot = useCallback(() => {
    setAuxiliaryView('terminal');
    setTerminalResetKey((current) => current + 1);
  }, []);

  const handleExplorerOpenFile = useCallback(
    (path: string) => {
      openFile(path);
      activateFiles();
    },
    [activateFiles, openFile],
  );

  const handleOpenChange = useCallback(
    (entry: { status: string; path: string }) => {
      if (entry.status === 'deleted') return;
      const path = resolveReviewFilePath(changesWorktreePath ?? projectRoot, entry.path);
      if (!path) return;
      openFile(path);
      activateFiles();
    },
    [activateFiles, openFile, changesWorktreePath, projectRoot],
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
      {projectRootStatus === 'unconfigured' ? (
        <p role="status" style={{ padding: 16 }}>
          {uiText('projects.configure.the.local.folder.in.the.project.s.harness.ab989a')}
        </p>
      ) : (
        <CodeExplorer
          key={`${projectRoot}\0${workspaceBoundaryRoot ?? ''}`}
          workspaceVersion={workspaceChange?.version ?? 0}
          changedPaths={workspaceChange?.changedPaths}
          onFileOpened={activateFiles}
          explorerResetKey={explorerResetKey}
        />
      )}
      <div style={filesToolbarBarStyle} role="toolbar" aria-label={uiText('code.explorer.tools.fd0247')}>
        <CodeExplorerToolbarControls onOpenFile={handleExplorerOpenFile} compact />
      </div>
    </div>
  );

  const sectionLabel = uiText(
    (
      {
        files: 'projects.workspace.files.705374',
        terminal: 'work.terminal',
        subagents: 'subagents.title',
        browser: 'components.browser.d4fd11',
        conversations: 'components.conversations.86d0e6',
        tasks: 'projects.tasks.and.runs.1c0514',
        changes: 'chat.changes.bf529a',
      } as Record<string, string>
    )[auxiliaryView] ?? 'harness.implementation.ui.28',
  );

  return (
    <>
      <div className="lk-work-side-panel-main">
        <WorkPanelTopTabBar
          view={auxiliaryView}
          ariaLabel={uiText('projects.side.panel.view.f35076')}
          navigation={(middle) => (
            <ReviewPanelViewToggle
              view={auxiliaryView}
              onViewChange={selectAuxiliaryView}
              showChangesOption={showChangesOption}
              showConversationsOption={showConversationsOption}
              showTasksOption={showTasksOption}
              onNavigateToFilesRoot={navigateToFilesRoot}
              onNavigateToTerminalRoot={navigateToTerminalRoot}
              split
              middle={middle}
            />
          )}
        />
        <Stack role="region" aria-label={sectionLabel} style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
          {auxiliaryView === 'tasks' ? <AgencyTasksPanel /> : null}
          {showConversationsOption ? (
            <nav
              aria-label={uiText('work.threads')}
              data-chat-conversation-index
              ref={conversationIndexHost?.setHostEl}
              style={{
                flex: 1,
                minHeight: 0,
                minWidth: 0,
                flexDirection: 'column',
                display: auxiliaryView === 'conversations' ? 'flex' : 'none',
              }}
            />
          ) : null}
          <div
            style={{
              flex: 1,
              minHeight: 0,
              minWidth: 0,
              display: auxiliaryView === 'files' || auxiliaryView === 'changes' ? 'flex' : 'none',
            }}
          >
            <RetainedLazySurface active={auxiliaryView === 'files' || auxiliaryView === 'changes'}>
              <Suspense fallback={null}>
                <CodeEditorArea
                  surfaceActive={auxiliaryView === 'files' || auxiliaryView === 'changes'}
                  workspaceChange={workspaceChange}
                  auxiliaryActive={auxiliaryView === 'changes'}
                  auxiliaryContent={
                    auxiliaryView === 'changes' ? (
                      <ChangesPanel
                        changes={visibleChanges}
                        isLoading={changesQuery.isLoading}
                        error={(changesQuery.error ?? null) as Error | null}
                        showHeader={false}
                        showRepositoryGroups={false}
                        parentConversationId={activeConversationId}
                        onOpenFile={handleOpenChange}
                      />
                    ) : null
                  }
                  onEditorTabActivate={activateFiles}
                  onFileSaved={() => void changesQuery.refetch()}
                  permanentExplorerTab
                  explorerContent={explorerContent}
                  separateTerminalTabs
                  onTerminalShortcut={() => void handleNewTerminal()}
                  dockTabsInTitleBar={auxiliaryView === 'files' ? 'files' : null}
                />
              </Suspense>
            </RetainedLazySurface>
          </div>
          <div
            style={{
              flex: 1,
              minHeight: 0,
              minWidth: 0,
              display: auxiliaryView === 'terminal' ? 'flex' : 'none',
            }}
          >
            <ReviewTerminalPanel visible={auxiliaryView === 'terminal'} listResetKey={terminalResetKey} onRequestCreateTerminal={handleNewTerminal} />
          </div>
          {activeConversationId ? (
            <div
              style={{
                flex: 1,
                minHeight: 0,
                minWidth: 0,
                display: auxiliaryView === 'subagents' ? 'flex' : 'none',
              }}
            >
              <SubagentsPanel
                key={activeConversationId}
                parentConversationId={activeConversationId}
                parentAgentId={parentAgentId}
                workspaceCwd={projectRoot}
                visible={auxiliaryView === 'subagents'}
                onBack={() => setAuxiliaryView(showConversationsOption ? 'conversations' : 'files')}
              />
            </div>
          ) : null}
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
        </Stack>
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

/**
 * Shared provider shell for the Files feature. The right-panel usage
 * ({@link WorkspaceFilesPanel}) mounts this so the explorer tree and the editor
 * resolve the same {@link ProjectProvider}/{@link EditorProvider} context — a file
 * opened from the tree lands in the editor regardless of where each lives.
 */
export function WorkspaceFilesProviders({ projectId, localFolderPath, children }: { projectId: string; localFolderPath: string; children: ReactNode }) {
  const worktrees = trpc.worktreeRouter.listProjectWorktrees.useQuery({ projectId }, { enabled: Boolean(projectId) });
  const [searchParams] = useSearchParams();
  const requestedRepository = searchParams.get('repository');
  const filesWorkspace = useMemo(
    () =>
      resolveWorkspaceFilesRoot({
        localFolderPath,
        repositories: worktrees.data?.repositories,
        selection: worktrees.data?.selection,
        requestedRepositoryPath: requestedRepository,
      }),
    [localFolderPath, worktrees.data?.repositories, worktrees.data?.selection, requestedRepository],
  );

  return (
    <ProjectProvider overrideProjectRoot={filesWorkspace.root} workspaceBoundaryRoot={filesWorkspace.boundaryRoot} projectScopeId={projectId}>
      <EditorProvider projectId={`${projectId}:workspace-files`}>
        <EditorTerminalSessionLifetimeOwner />
        {children}
      </EditorProvider>
    </ProjectProvider>
  );
}

export function WorkspaceFilesPanel({
  projectId,
  localFolderPath,
  showChangesOption = false,
  showConversationsOption = false,
  showTasksOption = false,
  defaultAgencyId = null,
}: {
  projectId: string;
  localFolderPath: string;
  showChangesOption?: boolean;
  showConversationsOption?: boolean;
  showTasksOption?: boolean;
  defaultAgencyId?: string | null;
}) {
  return (
    <WorkspaceFilesProviders projectId={projectId} localFolderPath={localFolderPath}>
      <Inline
        className="lk-work-side-panel-surface lk-work-side-panel-shell"
        as="aside"
        align="stretch"
        style={{ flex: 1, width: '100%', minWidth: 0, minHeight: 0, background: 'transparent' }}
        aria-label={uiText('harness.implementation.ui.28')}
      >
        <WorkspaceFilesPanelContent
          showChangesOption={showChangesOption}
          showConversationsOption={showConversationsOption}
          showTasksOption={showTasksOption}
          defaultAgencyId={defaultAgencyId}
        />
      </Inline>
    </WorkspaceFilesProviders>
  );
}

import { type CSSProperties, lazy, type ReactNode, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { RetainedLazySurface } from '@/client/lilka/components/molecules/RetainedLazySurface';
import { Inline, Stack } from '@/client/lilka/components/ui/layout';
import { ChangesPanel } from '@/client/lilka/features/chat/components/ChangesPanel/ChangesPanel';
import type { ReviewLineCommentPayload } from '@/client/lilka/features/chat/components/ChatComposer/ChatComposer';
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
import { isUserFacingGitBranch } from '@/server/shared/helpers/git-branch.helper';
import type { UUID } from '@/server/shared/types/uuid';
import { repositoryFolderLabel, resolveWorkspaceRepository, workspaceNeedsRepositoryPicker } from '../projectGitWorkspace';
import { AgencyTasksPanel } from './AgencyTasksPanel';
import { useWorkBrowserAgentActivity } from './browser/useWorkBrowserAgentActivity';
import { WorkBrowserPanel } from './browser/WorkBrowserPanel';
import { type ReviewAuxiliaryView, ReviewPanelViewToggle } from './ReviewPanelViewToggle';
import { ReviewTerminalPanel } from './ReviewTerminalPanel';
import { resolveReviewFilePath } from './reviewWorkspacePaths';
import { SubagentsPanel } from './SubagentsPanel';
import { WorkPanelTopTabBar } from './WorkPanelTabBarPortal';
import { WorkSidePanelFooter } from './WorkSidePanelFooter';
import { BarSegment, InlinePopover, PopoverGroup, PopoverRadioItem } from './WorkspaceChangesBar';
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
  minWidth: 0,
  display: 'flex',
  flexDirection: 'column',
  background: 'transparent',
};

type WorktreeDiffChoice = {
  mode: 'uncommitted' | 'branches';
  baseBranch: string;
  headBranch: string;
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
      if (view === 'tasks') return;
      if (searchParams.get('view') === 'agencies' || searchParams.has('task') || searchParams.has('agency')) {
        const next = new URLSearchParams(searchParams);
        next.delete('view');
        next.delete('agency');
        next.delete('task');
        setSearchParams(next, { replace: true });
      }
    },
    [searchParams, setSearchParams],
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
    const unregister = registerSideChatPanelActivator((parentId) => {
      // Explicit request to reveal the side-chats panel for `parentId`: remember it
      // so the bounce effect does not revert to files before the conversation param
      // catches up, then switch to the subagents view.
      pendingSubagentsParentRef.current = parentId;
      setAuxiliaryView('subagents');
    });
    return () => {
      unregister?.();
    };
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
  const [browserResetKey, setBrowserResetKey] = useState(0);
  const [tasksResetKey, setTasksResetKey] = useState(0);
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
  const showRepositoryPicker = workspaceNeedsRepositoryPicker(repositories);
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
  const activeChangesRepository = useMemo(() => resolveWorkspaceRepository(repositories, searchParams.get('repository')), [repositories, searchParams]);
  const setChangesRepositoryPath = useCallback(
    (repositoryPath: string) => {
      const next = new URLSearchParams(searchParams);
      next.set('repository', repositoryPath);
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams],
  );
  const activeChangesMember = useMemo(() => {
    if (!activeChangesRepository) return null;
    const selectedWorktreePath = changesSelection?.members.find((member) => member.repositoryPath === activeChangesRepository.repositoryPath)?.worktreePath;
    return (
      activeChangesRepository.worktrees.find((worktree) => worktree.worktreePath === selectedWorktreePath) ??
      activeChangesRepository.worktrees.find((worktree) => worktree.isMain) ??
      activeChangesRepository.worktrees[0] ??
      null
    );
  }, [activeChangesRepository, changesSelection]);
  const currentBranch = activeChangesMember ? (activeChangesMember.detached ? 'HEAD' : activeChangesMember.branch) : '';
  const availableBranches = useMemo(() => {
    const names = new Set<string>();
    for (const branch of activeChangesRepository?.branches ?? []) {
      if (isUserFacingGitBranch(branch) || branch === currentBranch) names.add(branch);
    }
    if (activeChangesMember?.baseBranch) names.add(activeChangesMember.baseBranch);
    if (currentBranch && currentBranch !== 'HEAD') names.add(currentBranch);
    return [...names].sort((left, right) => left.localeCompare(right));
  }, [activeChangesMember?.baseBranch, activeChangesRepository?.branches, currentBranch]);
  const defaultMainBranch = useMemo(() => {
    const mainWorktreeBranch = activeChangesRepository?.worktrees.find((worktree) => worktree.isMain && !worktree.detached && worktree.branch)?.branch;
    if (mainWorktreeBranch && mainWorktreeBranch !== currentBranch) return mainWorktreeBranch;
    const preferredMain = ['main', 'master', 'develop'].find((candidate) => availableBranches.includes(candidate) && candidate !== currentBranch);
    if (preferredMain) return preferredMain;
    return availableBranches.find((branch) => branch !== currentBranch) ?? mainWorktreeBranch ?? currentBranch;
  }, [activeChangesRepository?.worktrees, availableBranches, currentBranch]);
  const defaultBaseBranch = activeChangesMember?.baseBranch || defaultMainBranch || '';
  const [diffChoices, setDiffChoices] = useState<Record<string, WorktreeDiffChoice>>({});
  const diffKey = activeChangesMember?.worktreePath ?? activeChangesRepository?.repositoryPath ?? '';
  const storedDiffChoice = diffKey ? diffChoices[diffKey] : undefined;
  const diffChoice: WorktreeDiffChoice = {
    mode: storedDiffChoice?.mode ?? 'uncommitted',
    baseBranch: storedDiffChoice?.baseBranch || defaultBaseBranch,
    headBranch: currentBranch || storedDiffChoice?.headBranch || '',
  };
  const updateDiffChoice = useCallback(
    (patch: Partial<WorktreeDiffChoice>) => {
      if (!diffKey) return;
      setDiffChoices((current) => {
        const existing = current[diffKey] ?? {
          mode: 'uncommitted' as const,
          baseBranch: defaultBaseBranch,
          headBranch: currentBranch,
        };
        return { ...current, [diffKey]: { ...existing, ...patch } };
      });
    },
    [currentBranch, defaultBaseBranch, diffKey],
  );
  const branchComparison = useMemo(
    () =>
      diffChoice.mode === 'branches' && diffChoice.baseBranch && diffChoice.headBranch
        ? {
            baseBranch: diffChoice.baseBranch,
            headBranch: diffChoice.headBranch,
            mode: 'merge-base' as const,
            includeWorkingTree: true,
          }
        : undefined,
    [diffChoice.baseBranch, diffChoice.headBranch, diffChoice.mode],
  );
  const activeChangesSelection = useMemo(() => {
    if (!activeChangesMember) return null;
    return { version: 1 as const, members: [toWorkspaceSelectionInput(activeChangesMember)] };
  }, [activeChangesMember]);
  const changesQuery = trpc.worktreeRouter.queryWorkspaceChanges.useQuery(
    {
      projectId: projectId ?? '',
      selection: activeChangesSelection ?? undefined,
      repositoryPath: activeChangesRepository?.repositoryPath,
      comparison: branchComparison,
    },
    {
      enabled:
        showChangesOption && auxiliaryView === 'changes' && Boolean(projectId) && Boolean(activeChangesSelection?.members.length && activeChangesRepository),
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

  const auxiliaryViewRef = useRef(auxiliaryView);
  auxiliaryViewRef.current = auxiliaryView;
  const changesRefetchRef = useRef(changesQuery.refetch);
  changesRefetchRef.current = changesQuery.refetch;
  const worktreesRefetchRef = useRef(worktrees.refetch);
  worktreesRefetchRef.current = worktrees.refetch;
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleGitRefresh = useCallback(() => {
    if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    refreshTimerRef.current = setTimeout(() => {
      refreshTimerRef.current = null;
      void worktreesRefetchRef.current?.();
      if (auxiliaryViewRef.current === 'changes') void changesRefetchRef.current?.();
    }, 250);
  }, []);
  useEffect(() => {
    return () => {
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    };
  }, []);

  trpc.filesystemWatcherRouter.subscribeFolderChanges.useSubscription(
    { path: projectRoot, recursive: true, projectRoot: workspaceBoundaryRoot },
    {
      enabled: projectRootStatus === 'ready',
      onData: (event: unknown) => {
        const changedPaths = (event as { changedPaths?: unknown } | null)?.changedPaths;
        const paths = Array.isArray(changedPaths) ? changedPaths.filter((path): path is string => typeof path === 'string') : [];
        setWorkspaceChange((current) => ({
          version: (current?.version ?? 0) + 1,
          changedPaths: paths,
        }));
        scheduleGitRefresh();
      },
    },
  );
  trpc.filesystemWatcherRouter.subscribeFolderChanges.useSubscription(
    {
      path: changesWorktreePath,
      recursive: true,
      projectRoot: changesWorktreePath,
    },
    {
      enabled: projectRootStatus === 'ready' && Boolean(changesWorktreePath) && changesWorktreePath !== projectRoot,
      onData: () => scheduleGitRefresh(),
    },
  );

  const handleSendLineComment = useCallback((comment: ReviewLineCommentPayload) => {
    window.dispatchEvent(new CustomEvent('lilka:work:add-review-to-chat', { detail: comment }));
  }, []);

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

  const navigateToBrowserRoot = useCallback(() => {
    setAuxiliaryView('browser');
    setBrowserResetKey((current) => current + 1);
  }, []);

  const navigateToTasksRoot = useCallback(() => {
    setAuxiliaryView('tasks');
    setTasksResetKey((current) => current + 1);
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
      <WorkSidePanelFooter role="toolbar" ariaLabel={uiText('code.explorer.tools.fd0247')}>
        <CodeExplorerToolbarControls onOpenFile={handleExplorerOpenFile} compact />
      </WorkSidePanelFooter>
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
              onNavigateToBrowserRoot={navigateToBrowserRoot}
              onNavigateToTasksRoot={navigateToTasksRoot}
              split
              middle={middle}
            />
          )}
        />
        <Stack role="region" aria-label={sectionLabel} style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
          {showTasksOption || auxiliaryView === 'tasks' ? (
            <div
              style={{
                flex: 1,
                minHeight: 0,
                minWidth: 0,
                display: auxiliaryView === 'tasks' ? 'flex' : 'none',
              }}
            >
              <RetainedLazySurface active={auxiliaryView === 'tasks'}>
                <AgencyTasksPanel visible={auxiliaryView === 'tasks'} listResetKey={tasksResetKey} defaultAgencyId={defaultAgencyId} />
              </RetainedLazySurface>
            </div>
          ) : null}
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
                      <div style={explorerShellStyle}>
                        <ChangesPanel
                          changes={visibleChanges}
                          isLoading={changesQuery.isLoading}
                          error={(changesQuery.error ?? null) as Error | null}
                          emptyTitle={uiText(branchComparison ? 'projects.diff.branches' : 'components.clean.worktree.1fb3bb')}
                          emptyDescription={uiText(
                            branchComparison ? 'projects.diff.empty' : 'projects.there.are.no.staged.unstaged.or.untracked.changes.in.990750',
                          )}
                          showHeader={false}
                          showRepositoryGroups={false}
                          parentConversationId={activeConversationId}
                          cleanHeaderBranch={activeChangesRepository ? currentBranch || 'HEAD' : null}
                          cleanHeaderCommit={activeChangesMember?.baseSha ? activeChangesMember.baseSha.slice(0, 7) : null}
                          onViewRecentCommits={
                            activeChangesRepository
                              ? () => {
                                  if (diffChoice.mode === 'uncommitted' && defaultBaseBranch && defaultBaseBranch !== currentBranch) {
                                    updateDiffChoice({ mode: 'branches', baseBranch: defaultBaseBranch });
                                    return;
                                  }
                                  selectAuxiliaryView('terminal');
                                }
                              : undefined
                          }
                          onSendLineComment={handleSendLineComment}
                          onOpenFile={handleOpenChange}
                        />
                        {activeChangesRepository ? (
                          <WorkSidePanelFooter role="toolbar" wrap ariaLabel={uiText('projects.diff.mode')}>
                            {showRepositoryPicker ? (
                              <>
                                <InlinePopover
                                  ariaLabel={uiText('projects.select.repository.ab595a')}
                                  trigger={({ open, toggle, ref }) => (
                                    <BarSegment
                                      icon="Folder"
                                      label={repositoryFolderLabel(activeChangesRepository.repositoryRelativePath)}
                                      triggerRef={ref}
                                      onClick={toggle}
                                      open={open}
                                      ariaLabel={uiText('chat.repository.074421')}
                                      segment="repository"
                                    />
                                  )}
                                >
                                  <PopoverGroup label={uiText('projects.repositories.d552e4')}>
                                    {repositories.map((repository) => (
                                      <PopoverRadioItem
                                        key={repository.repositoryPath}
                                        active={repository.repositoryPath === activeChangesRepository.repositoryPath}
                                        icon="Folder"
                                        label={repositoryFolderLabel(repository.repositoryRelativePath)}
                                        onClick={() => setChangesRepositoryPath(repository.repositoryPath)}
                                      />
                                    ))}
                                  </PopoverGroup>
                                </InlinePopover>
                                <span style={toolbarDividerStyle} aria-hidden="true">
                                  /
                                </span>
                              </>
                            ) : null}

                            <InlinePopover
                              ariaLabel={uiText('projects.diff.mode')}
                              trigger={({ open, toggle, ref }) => (
                                <BarSegment
                                  icon={diffChoice.mode === 'branches' ? 'Git' : 'GitCommit'}
                                  label={uiText(diffChoice.mode === 'branches' ? 'projects.diff.branches' : 'projects.diff.uncommitted')}
                                  triggerRef={ref}
                                  onClick={toggle}
                                  open={open}
                                  ariaLabel={uiText('projects.diff.mode')}
                                  segment="diff-mode"
                                />
                              )}
                            >
                              <PopoverGroup label={uiText('projects.diff.mode')}>
                                <PopoverRadioItem
                                  active={diffChoice.mode === 'uncommitted'}
                                  icon="GitCommit"
                                  label={uiText('projects.diff.uncommitted')}
                                  onClick={() => updateDiffChoice({ mode: 'uncommitted' })}
                                />
                                <PopoverRadioItem
                                  active={diffChoice.mode === 'branches'}
                                  icon="Git"
                                  label={uiText('projects.diff.branches')}
                                  onClick={() => updateDiffChoice({ mode: 'branches' })}
                                />
                              </PopoverGroup>
                            </InlinePopover>

                            {diffChoice.mode === 'branches' ? (
                              <>
                                <InlinePopover
                                  ariaLabel={uiText('projects.diff.base')}
                                  trigger={({ open, toggle, ref }) => (
                                    <BarSegment
                                      icon="Git"
                                      label={diffChoice.baseBranch || uiText('projects.diff.base')}
                                      triggerRef={ref}
                                      onClick={toggle}
                                      open={open}
                                      ariaLabel={uiText('projects.diff.base')}
                                      segment="diff-base"
                                    />
                                  )}
                                >
                                  <PopoverGroup label={uiText('projects.diff.base')}>
                                    {availableBranches.map((branch) => (
                                      <PopoverRadioItem
                                        key={branch}
                                        active={branch === diffChoice.baseBranch}
                                        icon="Git"
                                        label={branch}
                                        onClick={() =>
                                          updateDiffChoice({
                                            baseBranch: branch,
                                          })
                                        }
                                      />
                                    ))}
                                  </PopoverGroup>
                                </InlinePopover>
                                {diffChoice.headBranch ? (
                                  <span
                                    style={branchTargetIndicatorStyle}
                                    title={uiText('projects.diff.comparing', {
                                      base: diffChoice.baseBranch,
                                      head: diffChoice.headBranch,
                                    })}
                                    data-diff-branch-target={diffChoice.headBranch}
                                  >
                                    <span aria-hidden="true">→</span>
                                    <span style={branchTargetNameStyle}>{diffChoice.headBranch}</span>
                                  </span>
                                ) : null}
                              </>
                            ) : null}
                          </WorkSidePanelFooter>
                        ) : null}
                      </div>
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
            <WorkBrowserPanel projectId={projectId ?? ''} visible={auxiliaryView === 'browser'} homeResetKey={browserResetKey} />
          </div>
        </Stack>
      </div>
    </>
  );
}

const toolbarDividerStyle: CSSProperties = {
  color: 'var(--lk-fg-4)',
  opacity: 0.6,
  padding: '0 2px',
  userSelect: 'none',
  fontSize: 11.5,
};

const branchTargetIndicatorStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  minWidth: 0,
  maxWidth: 180,
  color: 'var(--lk-fg-3)',
  fontSize: 11.5,
  fontWeight: 500,
  padding: '0 4px',
};

const branchTargetNameStyle: CSSProperties = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minWidth: 0,
  color: 'var(--lk-fg-2)',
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
        style={{
          flex: 1,
          width: '100%',
          minWidth: 0,
          minHeight: 0,
          background: 'transparent',
        }}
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

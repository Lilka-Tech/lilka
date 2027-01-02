import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/client/lilka/components/atoms/Button';
import { Inline } from '@/client/lilka/components/ui/layout';
import { useActiveProject } from '@/client/lilka/features/projects/contexts/ActiveProjectContext';
import { t as uiText } from '@/client/lilka/i18n';
import { trpc } from '@/client/lilka/service';
import type { WorkspaceSelection } from '@/server/lilka/projects/worktrees/domain/workspace-selection';
import type { UUID } from '@/server/shared/types/uuid';
import { repositoryFolderLabel, resolveWorkspaceRepository, workspaceNeedsRepositoryPicker } from '../projectGitWorkspace';
import { AgencyTasksPanel } from './AgencyTasksPanel';
import { BrokerReviewWorkspace } from './BrokerReviewWorkspace';
import { type ReviewAuxiliaryView, ReviewPanelViewToggle } from './ReviewPanelViewToggle';
import { WorkPanelTopTabBar } from './WorkPanelTabBarPortal';
import { useWorkAuxiliaryNavigation } from './workAuxiliaryNavigation';
import { toWorkspaceSelectionInput } from './workspace-selection-input';

export function WorkspaceChangesView({ projectId, showChangesOption = true }: { projectId: string; showChangesOption?: boolean }) {
  const utils = trpc.useUtils();
  const { scope } = useActiveProject();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeConversationId = searchParams.get('conversation');
  const projectFolderPath = scope?.project.localFolderPath ?? '';
  const worktrees = trpc.worktreeRouter.listProjectWorktrees.useQuery({ projectId });
  const importedLineages = trpc.worktreeRouter.listImportedLineages.useQuery({ projectId });
  const [importedLineageRef, setImportedLineageRef] = useState('');
  const openImportedLineage = trpc.worktreeRouter.openImportedLineage.useMutation({
    onSuccess: async (opened) => {
      setReviewWorktreePaths(Object.fromEntries(opened.members.map((member) => [member.repositoryPath, member.worktreePath])));
      await utils.worktreeRouter.listProjectWorktrees.invalidate({ projectId });
    },
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: These keys intentionally reset or refresh state when the owning context changes.
  useEffect(() => {
    setImportedLineageRef('');
  }, [projectId]);
  const repositories = worktrees.data?.repositories ?? [];
  const [reviewWorktreePaths, setReviewWorktreePaths] = useState<Record<string, string>>({});
  const [reviewSessions, setReviewSessions] = useState<Array<{ key: string; rootPath: string; repositoryPath: string; selection: WorkspaceSelection }>>([]);
  const [auxiliaryView, setAuxiliaryView] = useState<ReviewAuxiliaryView>(showChangesOption ? 'changes' : 'files');
  useWorkAuxiliaryNavigation(setAuxiliaryView);
  useEffect(() => {
    if (searchParams.get('view') === 'agencies' || searchParams.has('task')) setAuxiliaryView('tasks');
  }, [searchParams]);
  const fallbackSelection = useMemo(() => {
    if (!repositories.length) return null;
    const members = repositories.flatMap((repository) => {
      const member = repository.worktrees.find((worktree) => worktree.isMain) ?? repository.worktrees[0];
      return member ? [toWorkspaceSelectionInput(member)] : [];
    });
    return members.length === repositories.length ? { version: 1 as const, members } : null;
  }, [repositories]);
  const selection = useMemo(() => {
    if (!repositories.length) return null;
    const storedMembers = worktrees.data?.selection?.members ?? [];
    const members = repositories
      .map(
        (repository) =>
          storedMembers.find((member) => member.repositoryPath === repository.repositoryPath) ??
          fallbackSelection?.members.find((member) => member.repositoryPath === repository.repositoryPath),
      )
      .filter((member): member is NonNullable<typeof member> => Boolean(member));
    return members.length === repositories.length ? { version: 1 as const, members } : null;
  }, [fallbackSelection, repositories, worktrees.data?.selection?.members]);
  const showRepositoryPicker = workspaceNeedsRepositoryPicker(repositories);
  const activeRepository = resolveWorkspaceRepository(repositories, searchParams.get('repository'));
  const setRepositoryPath = (repositoryPath: string) =>
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.set('repository', repositoryPath);
        return next;
      },
      { replace: true },
    );
  const activeMember = activeRepository
    ? (activeRepository.worktrees.find(
        (member) =>
          member.worktreePath ===
          (reviewWorktreePaths[activeRepository.repositoryPath] ??
            selection?.members.find((candidate) => candidate.repositoryPath === activeRepository.repositoryPath)?.worktreePath),
      ) ??
      activeRepository.worktrees[0] ??
      null)
    : null;
  const reviewSelection = useMemo(
    () =>
      selection && activeMember
        ? {
            version: 1 as const,
            members: selection.members.map((member) =>
              toWorkspaceSelectionInput(member.repositoryPath === activeMember.repositoryPath ? activeMember : member),
            ),
          }
        : selection,
    [activeMember, selection],
  );
  const [diffChoices, setDiffChoices] = useState<Record<string, { mode: 'branches' | 'uncommitted'; baseBranch: string; headBranch: string }>>({});
  const diffKey = activeMember?.worktreePath ?? '';
  const defaultBase = activeMember?.baseBranch ?? activeRepository?.worktrees.find((member) => member.isMain)?.branch ?? activeMember?.branch ?? '';
  const diffChoice = diffChoices[diffKey] ?? {
    mode: activeMember?.baseBranch ? ('branches' as const) : ('uncommitted' as const),
    baseBranch: defaultBase,
    headBranch: activeMember?.detached ? 'HEAD' : (activeMember?.branch ?? ''),
  };
  const updateDiffChoice = (patch: Partial<typeof diffChoice>) => setDiffChoices((current) => ({ ...current, [diffKey]: { ...diffChoice, ...patch } }));
  const comparison =
    diffChoice.mode === 'branches' && diffChoice.baseBranch && diffChoice.headBranch
      ? { baseBranch: diffChoice.baseBranch, headBranch: diffChoice.headBranch }
      : undefined;
  const branchOptions = Array.from(new Set([...(activeRepository?.branches ?? []), diffChoice.baseBranch, diffChoice.headBranch].filter(Boolean)));
  const activeReviewSelection = useMemo(
    () => (activeMember ? { version: 1 as const, members: [toWorkspaceSelectionInput(activeMember)] } : undefined),
    [activeMember],
  );
  const changes = trpc.worktreeRouter.queryWorkspaceChanges.useQuery(
    { projectId, selection: activeReviewSelection, repositoryPath: activeRepository?.repositoryPath, comparison },
    { enabled: Boolean(activeReviewSelection?.members.length && activeRepository) },
  );
  const visibleChanges = (changes.data?.changes ?? []).filter(
    (change) => change.repositoryId === activeRepository?.repositoryPath || change.repositoryRelativePath === activeRepository?.repositoryRelativePath,
  );

  // Replace the previous polling (worktrees 15s / changes 10s) with filesystem-driven
  // invalidation. A short debounce coalesces bursts of file events into a single refetch.
  const invalidateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleWorkspaceRefresh = useCallback(() => {
    if (invalidateTimerRef.current) clearTimeout(invalidateTimerRef.current);
    invalidateTimerRef.current = setTimeout(() => {
      invalidateTimerRef.current = null;
      void utils.worktreeRouter.listProjectWorktrees.invalidate({ projectId });
      void utils.worktreeRouter.queryWorkspaceChanges.invalidate();
    }, 250);
  }, [projectId, utils]);
  useEffect(() => {
    return () => {
      if (invalidateTimerRef.current) clearTimeout(invalidateTimerRef.current);
    };
  }, []);
  // The project root can contain nested repositories and files at any depth; git-status
  // changes come from nested writes under .git/ (index, refs, …). A recursive watch is
  // required so those nested events reach the debounced invalidation. The watcher adapter
  // is built on native fs.watch precisely to make recursive watching cheap and EMFILE-safe.
  trpc.filesystemWatcherRouter.subscribeFolderChanges.useSubscription(
    { path: projectFolderPath, recursive: true, projectRoot: projectFolderPath },
    {
      enabled: Boolean(projectFolderPath),
      onData: () => scheduleWorkspaceRefresh(),
    },
  );

  trpc.filesystemWatcherRouter.subscribeFolderChanges.useSubscription(
    { path: activeMember?.worktreePath ?? projectFolderPath, recursive: true, projectRoot: activeMember?.worktreePath ?? projectFolderPath },
    {
      enabled: Boolean(activeMember && activeMember.worktreePath !== projectFolderPath),
      onData: () => scheduleWorkspaceRefresh(),
    },
  );

  const activeSession = useMemo(
    () =>
      activeMember && reviewSelection
        ? {
            key: `${activeMember.repositoryPath}:${activeMember.worktreePath}`,
            rootPath: activeMember.worktreePath,
            repositoryPath: activeMember.repositoryPath,
            selection: reviewSelection,
          }
        : null,
    [activeMember, reviewSelection],
  );

  useEffect(() => {
    if (!showChangesOption && auxiliaryView === 'changes') setAuxiliaryView('files');
  }, [auxiliaryView, showChangesOption]);

  useEffect(() => {
    if (!activeConversationId && auxiliaryView === 'subagents') setAuxiliaryView('files');
  }, [activeConversationId, auxiliaryView]);

  const parentConversationQuery = trpc.conversationRouter.queryConversationById.useQuery(
    { id: (activeConversationId ?? '') as UUID },
    { enabled: Boolean(activeConversationId) },
  );
  const parentAgentId = useMemo(() => {
    const targetId = (parentConversationQuery.data as { targetId?: unknown } | undefined)?.targetId;
    return typeof targetId === 'string' ? targetId : null;
  }, [parentConversationQuery.data]);

  useEffect(() => {
    if (!activeSession) return;
    setReviewSessions((current) => {
      const existing = current.find((session) => session.key === activeSession.key);
      if (existing) {
        if (existing.selection === activeSession.selection) return current;
        return current.map((session) => (session.key === activeSession.key ? activeSession : session));
      }
      return [...current, activeSession];
    });
  }, [activeSession]);

  const renderedSessions = activeSession ? [...reviewSessions.filter((session) => session.key !== activeSession.key), activeSession] : reviewSessions;

  const navigateToFilesRootRef = useRef<(() => void) | null>(null);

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
    )[auxiliaryView] ?? 'projects.workspace.review.4e8dfc',
  );

  return (
    <Inline
      className="lk-work-side-panel-surface lk-work-side-panel-shell"
      as="aside"
      align="stretch"
      style={{
        flex: 1,
        width: '100%',
        minWidth: 0,
        minHeight: 0,
        borderRight: '1px solid var(--lk-border)',
        background: 'transparent',
      }}
      aria-label={uiText('projects.workspace.review.4e8dfc')}
    >
      <div className="lk-work-side-panel-main">
        <WorkPanelTopTabBar view={auxiliaryView} title={sectionLabel} ariaLabel={uiText('projects.side.panel.view.f35076')} />
        {auxiliaryView === 'tasks' ? <AgencyTasksPanel /> : null}
        <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: auxiliaryView === 'tasks' ? 'none' : 'flex' }}>
          {renderedSessions.map((session) => {
            const isActive = session.key === activeSession?.key;
            return (
              <BrokerReviewWorkspace
                key={session.key}
                active={isActive}
                projectId={projectId}
                sessionKey={session.key}
                projectFolderPath={projectFolderPath}
                rootPath={session.rootPath}
                repositoryPath={session.repositoryPath}
                repositories={repositories}
                selection={isActive && activeSession ? activeSession.selection : session.selection}
                changes={isActive ? visibleChanges : []}
                branchComparison={Boolean(comparison)}
                isLoading={isActive && (worktrees.isLoading || changes.isLoading)}
                error={isActive ? ((worktrees.error ?? changes.error ?? openImportedLineage.error ?? importedLineages.error) as Error | null) : null}
                auxiliaryView={auxiliaryView}
                onAuxiliaryViewChange={setAuxiliaryView}
                parentConversationId={isActive ? activeConversationId : null}
                parentAgentId={isActive ? parentAgentId : null}
                onRefreshChanges={() => void changes.refetch()}
                onRegisterNavigateToFilesRoot={(handler) => {
                  if (isActive) navigateToFilesRootRef.current = handler;
                }}
                onSendLineComment={(comment) => {
                  window.dispatchEvent(new CustomEvent('lilka:work:add-review-to-chat', { detail: comment }));
                }}
              />
            );
          })}
        </div>
        {auxiliaryView === 'changes' && activeRepository ? (
          <div
            className="lk-diff-controls"
            role="toolbar"
            aria-label={uiText('projects.diff.mode')}
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 1fr) auto minmax(0, 1fr)',
              alignItems: 'center',
              gap: 6,
              padding: 8,
              borderTop: '1px solid var(--lk-border)',
            }}
          >
            {showRepositoryPicker ? (
              <select
                className="lk-select lk-control-compact"
                style={{ gridColumn: '1 / -1' }}
                aria-label={uiText('projects.select.repository.ab595a')}
                value={activeRepository.repositoryPath}
                onChange={(event) => setRepositoryPath(event.target.value)}
              >
                {repositories.map((repository) => (
                  <option key={repository.repositoryPath} value={repository.repositoryPath}>
                    {repositoryFolderLabel(repository.repositoryRelativePath)}
                  </option>
                ))}
              </select>
            ) : null}
            <select
              className="lk-select lk-control-compact"
              style={{ gridColumn: '1 / -1' }}
              aria-label={uiText('projects.diff.mode')}
              value={diffChoice.mode}
              onChange={(event) => updateDiffChoice({ mode: event.target.value as 'branches' | 'uncommitted' })}
            >
              <option value="branches">{uiText('projects.diff.branches')}</option>
              <option value="uncommitted">{uiText('projects.diff.uncommitted')}</option>
            </select>
            {diffChoice.mode === 'branches' ? (
              <>
                <select
                  className="lk-select lk-control-compact"
                  aria-label={uiText('projects.diff.base')}
                  value={diffChoice.baseBranch}
                  onChange={(event) => updateDiffChoice({ baseBranch: event.target.value })}
                  style={{ flex: 1, minWidth: 0 }}
                >
                  {branchOptions.map((branch) => (
                    <option key={branch} value={branch}>
                      {branch}
                    </option>
                  ))}
                </select>
                <span aria-hidden="true">→</span>
                <select
                  className="lk-select lk-control-compact"
                  aria-label={uiText('projects.diff.head')}
                  value={diffChoice.headBranch}
                  onChange={(event) => updateDiffChoice({ headBranch: event.target.value })}
                  style={{ flex: 1, minWidth: 0 }}
                >
                  {branchOptions.map((branch) => (
                    <option key={branch} value={branch}>
                      {branch}
                    </option>
                  ))}
                </select>
              </>
            ) : null}
          </div>
        ) : null}
        {importedLineages.data?.length ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, padding: '6px 8px', borderTop: '1px solid var(--lk-border)', alignItems: 'center' }}>
            <select
              className="lk-select lk-control-compact"
              aria-label={uiText('components.shared.workspace.32abb4')}
              value={importedLineageRef}
              onChange={(event) => setImportedLineageRef(event.target.value)}
              style={{
                flex: '1 1 160px',
                minWidth: 0,
                height: 28,
                background: 'var(--lk-bg-2)',
                color: 'var(--lk-fg)',
                border: '1px solid var(--lk-border)',
                borderRadius: 4,
              }}
            >
              <option value="">{uiText('components.shared.workspaces.e3dde4')}</option>
              {importedLineages.data.map((item) => (
                <option key={item.ref} value={item.ref} disabled={!item.reviewed}>
                  {item.repositoryRelativePath} · {item.destinationBranch} · {item.headSha.slice(0, 8)}
                  {item.reviewed ? '' : uiText('projects.review.pending.4e4e2a')}
                </option>
              ))}
            </select>
            <Button
              variant="ghost"
              type="button"
              disabled={!importedLineages.data.some((item) => item.ref === importedLineageRef && item.reviewed) || openImportedLineage.isPending}
              onClick={() => openImportedLineage.mutate({ projectId, lineageRef: importedLineageRef })}
            >
              {openImportedLineage.isPending ? uiText('components.opening.a46e25') : uiText('projects.open.workspace.e90243')}
            </Button>
          </div>
        ) : null}
      </div>
      <div className="lk-work-aux-rail">
        <div className="lk-work-aux-rail__top" aria-hidden="true" />
        <ReviewPanelViewToggle
          view={auxiliaryView}
          onViewChange={(view) => setAuxiliaryView(view)}
          showChangesOption={showChangesOption}
          onNavigateToFilesRoot={() => navigateToFilesRootRef.current?.()}
          expandToFill
        />
      </div>
    </Inline>
  );
}
